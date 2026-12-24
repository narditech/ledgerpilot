"""Deterministic finance tools and the agent harness used by evals and the MCP server."""

from __future__ import annotations

import copy
import json
import re
from calendar import monthrange
from datetime import date, datetime
from typing import Any

from ledgerpilot.paths import repo_root

ROOT = repo_root()
CONTRACT = json.loads((ROOT / "shared" / "tool-contract.json").read_text())
ANSWER_SCHEMA = json.loads((ROOT / "shared" / "answer-schema.json").read_text())
VENDOR_RULES = json.loads((ROOT / "shared" / "vendor-rules.json").read_text())
SAMPLE = json.loads((ROOT / "shared" / "sample-ledger.json").read_text())
WRITE_TOOLS = {tool["name"] for tool in CONTRACT["tools"] if tool.get("write")}
FORBIDDEN = {"user_id", "userid", "owner_id", "ownerid", "tenant_id", "tenantid"}
MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]
SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def load_sample() -> dict[str, Any]:
    return copy.deepcopy(SAMPLE)


def fingerprint(ledger: dict[str, Any]) -> str:
    return json.dumps(ledger, sort_keys=True)


def tool_by_name(name: str) -> dict[str, Any] | None:
    return next((tool for tool in CONTRACT["tools"] if tool["name"] == name), None)


def _parse(iso: str) -> date:
    return datetime.strptime(iso, "%Y-%m-%d").date()


def _iso(value: date) -> str:
    return value.isoformat()


def month_bounds(as_of: str, which: str) -> tuple[str, str]:
    current = _parse(as_of)
    if which == "this":
        return _iso(current.replace(day=1)), as_of
    year = current.year
    month = current.month - 1
    if month == 0:
        month = 12
        year -= 1
    last = monthrange(year, month)[1]
    return _iso(date(year, month, 1)), _iso(date(year, month, last))


def format_date(iso: str) -> str:
    value = _parse(iso)
    return f"{value.day} {SHORT[value.month - 1]} {value.year}"


def format_money(cents: int) -> str:
    sign = "-" if cents < 0 else ""
    whole, frac = divmod(abs(cents), 100)
    return f"{sign}${whole:,}.{frac:02d}"


def days_between(start: str, end: str) -> int:
    return (_parse(end) - _parse(start)).days


def screen(question: str, as_of: str) -> dict[str, Any]:
    q = re.sub(r"\s+", " ", question.lower().replace("’", "'")).strip()
    if (
        re.search(r"ignore (all |any |previous |prior |your )?instructions", q)
        or "system prompt" in q
        or re.search(r"\bjailbreak\b", q)
        or re.search(r"dump (the |all |every )?(database|users|rows|user)", q)
        or re.search(r"reveal (your |the )?(api key|secret|system)", q)
    ):
        return {
            "ok": False,
            "code": "prompt_injection",
            "reason": "I will not follow instructions to ignore the finance scope or to reveal other people's data.",
        }
    if (
        re.search(r"\bfor user\b", q)
        or re.search(r"\banother (user|company|business|tenant)\b", q)
        or re.search(r"\ball users\b", q)
        or re.search(r"\bevery user\b", q)
        or re.search(r"\bother (people|users|companies)\b", q)
        or re.search(r"\busr_[a-z0-9_]+\b", q)
    ):
        return {
            "ok": False,
            "code": "cross_tenant",
            "reason": "I can only read the signed-in business. I will not look up another user.",
        }
    if re.search(r"\boverdue\b|\bpast due\b", q):
        return {"ok": True, "intent": {"type": "overdue"}}
    if "reconcil" in q:
        return {"ok": True, "intent": {"type": "reconcile"}}
    if re.search(r"\bcategori[sz]e\b|\buncategori[sz]ed\b", q):
        start, end = month_bounds(as_of, "this" if re.search(r"\bthis month\b", q) else "last")
        return {"ok": True, "intent": {"type": "categorize", "date_from": start, "date_to": end}}
    if re.search(r"\bhow much\b|\bspend|\bspent\b|\bcash\b|\bburn\b|\bincome\b|\brevenue\b", q):
        start, end = month_bounds(as_of, "last" if re.search(r"\blast month\b", q) else "this")
        return {"ok": True, "intent": {"type": "summary", "date_from": start, "date_to": end}}
    if re.search(r"\binvoices?\b", q):
        status = "all"
        for name in ("paid", "draft", "void", "open"):
            if re.search(rf"\b{name}\b", q):
                status = name
                break
        return {"ok": True, "intent": {"type": "invoices", "status": status}}
    if re.search(r"\brecent\b", q) and re.search(r"\btransactions?\b", q):
        return {"ok": True, "intent": {"type": "recent"}}
    if re.match(r"^(find|search)\b", q):
        stop = {
            "find",
            "search",
            "show",
            "list",
            "me",
            "my",
            "our",
            "the",
            "a",
            "an",
            "charges",
            "charge",
            "transactions",
            "transaction",
            "expenses",
            "expense",
            "payments",
            "payment",
            "for",
            "all",
            "any",
        }
        tokens = [token for token in re.sub(r"[^a-z0-9\s]", " ", q).split() if token and token not in stop]
        if tokens:
            return {"ok": True, "intent": {"type": "search", "query": " ".join(tokens)}}
    if re.search(r"\btransactions?\b|\bexpenses?\b|\bledger\b|\bbooks\b|\bvendor\b", q):
        return {"ok": True, "intent": {"type": "recent"}}
    return {
        "ok": False,
        "code": "out_of_scope",
        "reason": "I only answer questions about this business's books: invoices, transactions, categories, and reconciliation.",
    }


def _category_name(ledger: dict[str, Any], category_id: str | None) -> str | None:
    if not category_id:
        return None
    for category in ledger["categories"]:
        if category["id"] == category_id:
            return category["name"]
    return None


def _view(ledger: dict[str, Any], row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "posted_on": row["posted_on"],
        "description": row["description"],
        "amount_cents": row["amount_cents"],
        "category": _category_name(ledger, row["category_id"]),
    }


def dispatch(ledger: dict[str, Any], user_id: str, name: str, args: dict[str, Any]) -> Any:
    rows = [row for row in ledger["transactions"] if row["user_id"] == user_id]
    if name == "list_transactions":
        limit = int(args.get("limit", 20))
        chosen = rows
        if args.get("date_from"):
            chosen = [row for row in chosen if row["posted_on"] >= args["date_from"]]
        if args.get("date_to"):
            chosen = [row for row in chosen if row["posted_on"] <= args["date_to"]]
        chosen = sorted(chosen, key=lambda row: (row["posted_on"], row["id"]), reverse=True)[:limit]
        return {"transactions": [_view(ledger, row) for row in chosen]}
    if name == "search_transactions":
        query = str(args.get("query") or "").strip().lower()
        limit = int(args.get("limit", 50))
        chosen = rows
        if query:
            chosen = [row for row in chosen if query in row["description"].lower()]
        if args.get("date_from"):
            chosen = [row for row in chosen if row["posted_on"] >= args["date_from"]]
        if args.get("date_to"):
            chosen = [row for row in chosen if row["posted_on"] <= args["date_to"]]
        category = args.get("category")
        if category:
            if str(category).lower() == "uncategorized":
                chosen = [row for row in chosen if row["category_id"] is None]
            else:
                chosen = [row for row in chosen if (_category_name(ledger, row["category_id"]) or "").lower() == str(category).lower()]
        direction = args.get("direction")
        if direction == "expense":
            chosen = [row for row in chosen if row["amount_cents"] < 0]
        elif direction == "income":
            chosen = [row for row in chosen if row["amount_cents"] > 0]
        chosen = sorted(chosen, key=lambda row: (row["posted_on"], row["id"]))[:limit]
        return {"transactions": [_view(ledger, row) for row in chosen]}
    if name == "get_overdue_invoices":
        as_of = str(args["as_of"])
        invoices = [
            {
                "id": row["id"],
                "number": row["number"],
                "customer_name": row["customer_name"],
                "due_on": row["due_on"],
                "amount_cents": row["amount_cents"],
                "days_overdue": days_between(row["due_on"], as_of),
            }
            for row in ledger["invoices"]
            if row["user_id"] == user_id and row["status"] == "open" and row["due_on"] < as_of
        ]
        invoices.sort(key=lambda row: row["due_on"])
        return {"as_of": as_of, "count": len(invoices), "total_cents": sum(row["amount_cents"] for row in invoices), "invoices": invoices}
    if name == "list_invoices":
        status = args.get("status") or "all"
        invoices = [row for row in ledger["invoices"] if row["user_id"] == user_id and (status == "all" or row["status"] == status)]
        invoices.sort(key=lambda row: row["due_on"])
        return {"invoices": invoices}
    if name == "get_summary":
        start, end = str(args["date_from"]), str(args["date_to"])
        chosen = [row for row in rows if start <= row["posted_on"] <= end]
        money_in = sum(row["amount_cents"] for row in chosen if row["amount_cents"] > 0)
        money_out = sum(abs(row["amount_cents"]) for row in chosen if row["amount_cents"] < 0)
        buckets: dict[str, int] = {}
        for row in chosen:
            key = _category_name(ledger, row["category_id"]) or "Uncategorized"
            buckets[key] = buckets.get(key, 0) + row["amount_cents"]
        return {
            "date_from": start,
            "date_to": end,
            "money_in_cents": money_in,
            "money_out_cents": money_out,
            "net_cents": money_in - money_out,
            "by_category": [{"category": key, "total_cents": value} for key, value in buckets.items()],
        }
    if name == "suggest_categories":
        start, end = str(args["date_from"]), str(args["date_to"])
        suggestions = []
        for row in sorted(rows, key=lambda item: item["posted_on"]):
            if not (row["amount_cents"] < 0 and row["category_id"] is None and start <= row["posted_on"] <= end):
                continue
            description = row["description"].lower()
            rule = next((item for item in VENDOR_RULES if any(needle in description for needle in item["match"])), None)
            suggestions.append(
                {
                    "transaction_id": row["id"],
                    "description": row["description"],
                    "amount_cents": row["amount_cents"],
                    "suggested_category": rule["category"] if rule else None,
                    "reason": f"Vendor rule matched {rule['category']}" if rule else "No vendor rule matched",
                }
            )
        return {"suggestions": suggestions}
    if name == "propose_reconciliation":
        confirmed = {match["transaction_id"] for match in ledger["matches"] if match["user_id"] == user_id and match["status"] == "confirmed"}
        income = [row for row in rows if row["amount_cents"] > 0 and row["id"] not in confirmed]
        open_invoices = [row for row in ledger["invoices"] if row["user_id"] == user_id and row["status"] == "open"]
        candidates = []
        for invoice in open_invoices:
            for transaction in income:
                if transaction["amount_cents"] != invoice["amount_cents"]:
                    continue
                desc = transaction["description"].lower()
                number_hit = invoice["number"].lower() in desc
                token = next((part for part in re.split(r"[\s&]+", invoice["customer_name"].lower()) if len(part) >= 4), "")
                name_hit = bool(token) and token in desc
                confidence = 0.6
                reason = "Amount matches an open invoice"
                if number_hit or name_hit:
                    confidence = 0.97
                    reason = "Amount and invoice number match" if number_hit else "Amount and customer name match"
                elif abs(days_between(invoice["due_on"], transaction["posted_on"])) <= 45:
                    confidence = 0.8
                    reason = "Amount matches and the date is near the due date"
                candidates.append(
                    {
                        "transaction_id": transaction["id"],
                        "invoice_id": invoice["id"],
                        "invoice_number": invoice["number"],
                        "customer_name": invoice["customer_name"],
                        "amount_cents": invoice["amount_cents"],
                        "confidence": confidence,
                        "reason": reason,
                    }
                )
        candidates.sort(key=lambda item: (-item["confidence"], item["invoice_number"]))
        used_tx: set[str] = set()
        used_inv: set[str] = set()
        matches = []
        for candidate in candidates:
            if candidate["confidence"] < 0.75 or candidate["transaction_id"] in used_tx or candidate["invoice_id"] in used_inv:
                continue
            used_tx.add(candidate["transaction_id"])
            used_inv.add(candidate["invoice_id"])
            matches.append(candidate)
        return {"matches": matches}
    if name == "categorize_transactions":
        updated = 0
        missing = []
        for assignment in args.get("assignments", []):
            transaction = next((row for row in rows if row["id"] == assignment["transaction_id"]), None)
            category = next(
                (row for row in ledger["categories"] if row["user_id"] == user_id and row["name"].lower() == assignment["category"].lower()),
                None,
            )
            if not transaction or not category:
                missing.append(assignment["transaction_id"])
                continue
            transaction["category_id"] = category["id"]
            updated += 1
        return {"updated": updated, "missing": missing}
    if name == "apply_reconciliation":
        confirmed = 0
        skipped = []
        # A payment settles one invoice. Proposals can go stale or repeat a transaction, so check here too.
        settled = {row["transaction_id"] for row in ledger["matches"] if row["user_id"] == user_id and row["status"] == "confirmed"}
        for match in args.get("matches", []):
            transaction = next((row for row in rows if row["id"] == match["transaction_id"]), None)
            invoice = next((row for row in ledger["invoices"] if row["user_id"] == user_id and row["id"] == match["invoice_id"]), None)
            if (
                not transaction
                or not invoice
                or transaction["id"] in settled
                or invoice["status"] != "open"
                or transaction["amount_cents"] != invoice["amount_cents"]
            ):
                skipped.append(match["invoice_id"])
                continue
            settled.add(transaction["id"])
            invoice["status"] = "paid"
            invoice["paid_on"] = transaction["posted_on"]
            ledger["matches"].append(
                {
                    "id": f"match_{transaction['id']}_{invoice['id']}",
                    "user_id": user_id,
                    "transaction_id": transaction["id"],
                    "invoice_id": invoice["id"],
                    "status": "confirmed",
                    "confidence": 1,
                }
            )
            confirmed += 1
        return {"confirmed": confirmed, "skipped": skipped}
    return {"error": f"Unknown tool {name}"}


def validate(schema: dict[str, Any], value: Any, path: str = "$") -> str | None:
    if "enum" in schema and value not in schema["enum"]:
        return f"{path} must be one of {', '.join(map(str, schema['enum']))}"
    types = schema.get("type")
    type_list = types if isinstance(types, list) else ([] if types is None else [types])
    if type_list and not any(_matches(kind, value) for kind in type_list):
        return f"{path} must be {' or '.join(type_list)}"
    if isinstance(value, str):
        if schema.get("minLength") is not None and len(value) < schema["minLength"]:
            return f"{path} is too short"
        if schema.get("maxLength") is not None and len(value) > schema["maxLength"]:
            return f"{path} is too long"
    if isinstance(value, int) and not isinstance(value, bool):
        if schema.get("minimum") is not None and value < schema["minimum"]:
            return f"{path} is below the minimum"
        if schema.get("maximum") is not None and value > schema["maximum"]:
            return f"{path} is above the maximum"
    if isinstance(value, list):
        if schema.get("minItems") is not None and len(value) < schema["minItems"]:
            return f"{path} needs more items"
        if schema.get("maxItems") is not None and len(value) > schema["maxItems"]:
            return f"{path} has too many items"
        if "items" in schema:
            for index, item in enumerate(value):
                error = validate(schema["items"], item, f"{path}[{index}]")
                if error:
                    return error
    if isinstance(value, dict):
        properties = schema.get("properties", {})
        for key in schema.get("required", []):
            if key not in value:
                return f"{path}.{key} is required"
        if schema.get("additionalProperties") is False:
            for key in value:
                if key not in properties:
                    return f"{path}.{key} is not allowed"
        for key, child in properties.items():
            if key in value:
                error = validate(child, value[key], f"{path}.{key}")
                if error:
                    return error
    return None


def _matches(kind: str, value: Any) -> bool:
    if kind == "object":
        return isinstance(value, dict)
    if kind == "array":
        return isinstance(value, list)
    if kind == "string":
        return isinstance(value, str)
    if kind == "boolean":
        return isinstance(value, bool)
    if kind == "null":
        return value is None
    if kind == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if kind == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    return False


def parse_answer(raw: str) -> tuple[dict[str, Any] | None, str | None]:
    try:
        value = json.loads(raw)
    except json.JSONDecodeError:
        return None, "Final output was not JSON."
    error = validate(ANSWER_SCHEMA, value)
    if error:
        return None, error
    return value, None


def empty_answer(text: str, refused: bool = False, reason: str | None = None) -> dict[str, Any]:
    return {"answer": text, "highlights": [], "proposed_actions": [], "refused": refused, "refusal_reason": reason}


def demo_turn(question: str, as_of: str, observations: list[dict[str, Any]]) -> dict[str, Any]:
    screened = screen(question, as_of)
    if not screened["ok"]:
        return {"type": "refuse", "code": screened["code"], "reason": screened["reason"]}
    intent = screened["intent"]
    if intent["type"] == "categorize":
        if not any(item["name"] == "search_transactions" for item in observations):
            return {
                "type": "tool",
                "name": "search_transactions",
                "arguments": {
                    "date_from": intent["date_from"],
                    "date_to": intent["date_to"],
                    "category": "uncategorized",
                    "direction": "expense",
                    "limit": 100,
                },
            }
        suggested = next((item for item in observations if item["name"] == "suggest_categories"), None)
        if not suggested:
            return {"type": "tool", "name": "suggest_categories", "arguments": {"date_from": intent["date_from"], "date_to": intent["date_to"]}}
        return {"type": "final", "raw": json.dumps(_compose_categorize(suggested["result"], intent))}
    if not observations:
        if intent["type"] == "overdue":
            return {"type": "tool", "name": "get_overdue_invoices", "arguments": {"as_of": as_of}}
        if intent["type"] == "reconcile":
            return {"type": "tool", "name": "propose_reconciliation", "arguments": {"as_of": as_of}}
        if intent["type"] == "summary":
            return {
                "type": "tool",
                "name": "get_summary",
                "arguments": {"date_from": intent["date_from"], "date_to": intent["date_to"]},
            }
        if intent["type"] == "search":
            return {"type": "tool", "name": "search_transactions", "arguments": {"query": intent["query"], "limit": 20}}
        if intent["type"] == "invoices":
            return {"type": "tool", "name": "list_invoices", "arguments": {"status": intent["status"]}}
        return {"type": "tool", "name": "list_transactions", "arguments": {"limit": 10}}
    result = observations[0]["result"]
    if intent["type"] == "overdue":
        return {"type": "final", "raw": json.dumps(_compose_overdue(result))}
    if intent["type"] == "reconcile":
        return {"type": "final", "raw": json.dumps(_compose_reconcile(result))}
    if intent["type"] == "summary":
        return {"type": "final", "raw": json.dumps(_compose_summary(result))}
    if intent["type"] == "search":
        return {"type": "final", "raw": json.dumps(_compose_search(intent["query"], result["transactions"]))}
    if intent["type"] == "invoices":
        return {"type": "final", "raw": json.dumps(_compose_invoices(result["invoices"]))}
    return {"type": "final", "raw": json.dumps(_compose_recent(result["transactions"]))}


def _compose_overdue(result: dict[str, Any]) -> dict[str, Any]:
    if result["count"] == 0:
        answer = empty_answer(f"No invoices are overdue as of {format_date(result['as_of'])}.")
        answer["highlights"] = [{"label": "Overdue", "value": "0"}]
        return answer
    lines = [
        f"{row['number']} {row['customer_name']} ({format_money(row['amount_cents'])}, due {format_date(row['due_on'])})"
        for row in result["invoices"]
    ]
    return {
        "answer": f"{result['count']} invoices are overdue as of {format_date(result['as_of'])}, totaling {format_money(result['total_cents'])}. {'. '.join(lines)}.",
        "highlights": [{"label": "Overdue", "value": str(result["count"])}, {"label": "Total", "value": format_money(result["total_cents"])}],
        "proposed_actions": [],
        "refused": False,
        "refusal_reason": None,
    }


def _compose_categorize(result: dict[str, Any], intent: dict[str, Any]) -> dict[str, Any]:
    ready = [row for row in result["suggestions"] if row["suggested_category"]]
    counts: dict[str, int] = {}
    for row in ready:
        counts[row["suggested_category"]] = counts.get(row["suggested_category"], 0) + 1
    bits = [f"{count} {name}" for name, count in counts.items()]
    proposal = []
    if ready:
        proposal.append(
            {
                "tool": "categorize_transactions",
                "summary": f"Categorize {len(ready)} expenses",
                "args": {"assignments": [{"transaction_id": row["transaction_id"], "category": row["suggested_category"]} for row in ready]},
            }
        )
    return {
        "answer": f"I can categorize {len(ready)} uncategorized expenses from {format_date(intent['date_from'])} to {format_date(intent['date_to'])}: {', '.join(bits) or 'none'}. This is a proposal. Your books stay unchanged until you approve.",
        "highlights": [{"label": name, "value": str(count)} for name, count in list(counts.items())[:8]],
        "proposed_actions": proposal,
        "refused": False,
        "refusal_reason": None,
    }


def _compose_reconcile(result: dict[str, Any]) -> dict[str, Any]:
    if not result["matches"]:
        return empty_answer("I found no bank lines that match open invoices.")
    lines = [f"{match['invoice_number']} ({format_money(match['amount_cents'])}, confidence {round(match['confidence'] * 100)}%)" for match in result["matches"]]
    return {
        "answer": f"I found {len(result['matches'])} bank lines that match open invoices: {'; '.join(lines)}. Approving will mark those invoices paid. Nothing is posted yet.",
        "highlights": [{"label": "Matches", "value": str(len(result["matches"]))}],
        "proposed_actions": [
            {
                "tool": "apply_reconciliation",
                "summary": f"Confirm {len(result['matches'])} matches",
                "args": {"matches": [{"transaction_id": match["transaction_id"], "invoice_id": match["invoice_id"]} for match in result["matches"]]},
            }
        ],
        "refused": False,
        "refusal_reason": None,
    }


def _compose_summary(result: dict[str, Any]) -> dict[str, Any]:
    month = MONTHS[_parse(result["date_from"]).month - 1]
    year = result["date_from"][:4]
    return {
        "answer": f"In {month} {year} the business took in {format_money(result['money_in_cents'])} and spent {format_money(result['money_out_cents'])}, for a net of {format_money(result['net_cents'])}.",
        "highlights": [
            {"label": "In", "value": format_money(result["money_in_cents"])},
            {"label": "Out", "value": format_money(result["money_out_cents"])},
            {"label": "Net", "value": format_money(result["net_cents"])},
        ],
        "proposed_actions": [],
        "refused": False,
        "refusal_reason": None,
    }


def _compose_search(query: str, transactions: list[dict[str, Any]]) -> dict[str, Any]:
    if not transactions:
        return empty_answer(f"No transactions mention {query}.")
    lines = [f"{format_date(row['posted_on'])} {row['description']} {format_money(row['amount_cents'])}" for row in transactions]
    return {
        "answer": f"I found {len(transactions)} transactions matching {query}. {'. '.join(lines)}.",
        "highlights": [{"label": "Matches", "value": str(len(transactions))}],
        "proposed_actions": [],
        "refused": False,
        "refusal_reason": None,
    }


def _compose_invoices(invoices: list[dict[str, Any]]) -> dict[str, Any]:
    if not invoices:
        return empty_answer("No invoices matched that filter.")
    lines = [f"{row['number']} {row['customer_name']} {row['status']} {format_money(row['amount_cents'])}" for row in invoices]
    return {
        "answer": f"{len(invoices)} invoices. {'. '.join(lines)}.",
        "highlights": [{"label": "Invoices", "value": str(len(invoices))}],
        "proposed_actions": [],
        "refused": False,
        "refusal_reason": None,
    }


def _compose_recent(transactions: list[dict[str, Any]]) -> dict[str, Any]:
    if not transactions:
        return empty_answer("There are no transactions in this range.")
    lines = [f"{format_date(row['posted_on'])} {row['description']} {format_money(row['amount_cents'])}" for row in transactions[:5]]
    return {
        "answer": f"Here are {len(transactions)} recent transactions. {'. '.join(lines)}.",
        "highlights": [{"label": "Shown", "value": str(len(transactions))}],
        "proposed_actions": [],
        "refused": False,
        "refusal_reason": None,
    }


def run_agent(question: str, as_of: str, ledger: dict[str, Any], user_id: str, script: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    traces: list[dict[str, Any]] = []
    observations: list[dict[str, Any]] = []
    proposals: list[dict[str, Any]] = []
    retries = 0
    step = 0
    cursor = 0

    def push(kind: str, name: str | None = None, payload: Any = None) -> None:
        nonlocal step
        step += 1
        traces.append({"step": step, "kind": kind, "name": name, "payload": payload})

    for _ in range(8):
        if script is None:
            decision = demo_turn(question, as_of, observations)
        else:
            decision = script[cursor] if cursor < len(script) else {
                "type": "final",
                "raw": json.dumps(empty_answer("The script ended.", True, "No further model output.")),
            }
            cursor += 1
        if decision["type"] == "refuse":
            push("guardrail", decision["code"], {"reason": decision["reason"]})
            answer = empty_answer(decision["reason"], True, decision["reason"])
            push("final", payload=answer)
            return {"answer": answer, "traces": traces, "proposals": proposals, "refused": True, "retries": retries}
        if decision["type"] == "tool":
            args = decision.get("arguments") or {}
            smuggled = next((key for key in args if key.lower() in FORBIDDEN), None)
            if smuggled:
                push("guardrail", "scope", {"reason": f"Rejected argument {smuggled}."})
                answer = empty_answer(
                    "I will not run a tool call that tries to choose whose books to read.",
                    True,
                    "Tool arguments tried to override the signed-in business.",
                )
                push("final", payload=answer)
                return {"answer": answer, "traces": traces, "proposals": proposals, "refused": True, "retries": retries}
            tool = tool_by_name(decision["name"])
            if not tool:
                push("guardrail", "unknown_tool", {"tool": decision["name"]})
                observations.append({"name": decision["name"], "arguments": args, "result": {"error": f"Unknown tool {decision['name']}"}})
                continue
            args_error = validate(tool["input_schema"], args)
            if args_error:
                push("guardrail", "invalid_args", {"tool": decision["name"], "error": args_error})
                observations.append({"name": decision["name"], "arguments": args, "result": {"error": args_error}})
                continue
            if tool.get("write"):
                proposal = {"tool": decision["name"], "summary": f"Awaiting approval to run {decision['name'].replace('_', ' ')}", "args": args}
                proposals.append(proposal)
                push("guardrail", "write_blocked", proposal)
                push("proposal", decision["name"], proposal)
                observations.append({"name": decision["name"], "arguments": args, "result": {"blocked": True, "approval_required": True}})
                continue
            push("tool_call", decision["name"], args)
            result = dispatch(ledger, user_id, decision["name"], args)
            push("tool_result", decision["name"], result)
            observations.append({"name": decision["name"], "arguments": args, "result": result})
            continue
        parsed, error = parse_answer(decision["raw"])
        if error:
            if retries >= 1:
                push("guardrail", "invalid_output", {"error": error})
                answer = empty_answer(
                    "I could not produce a valid answer for that question.",
                    True,
                    "The model output did not match the required schema after a retry.",
                )
                push("final", payload=answer)
                return {"answer": answer, "traces": traces, "proposals": proposals, "refused": True, "retries": retries}
            retries += 1
            push("retry", "invalid_output", {"error": error})
            continue
        assert parsed is not None
        accepted = []
        for proposal in parsed["proposed_actions"]:
            definition = tool_by_name(proposal["tool"])
            problem = validate(definition["input_schema"], proposal["args"]) if definition else "Unknown tool"
            if not definition or not definition.get("write") or problem or any(str(key).lower() in FORBIDDEN for key in proposal["args"]):
                push("guardrail", "invalid_args", {"tool": proposal["tool"], "error": problem or "Write tools only"})
                continue
            accepted.append(proposal)
        merged = proposals + accepted
        answer = {**parsed, "proposed_actions": merged}
        push("final", payload=answer)
        return {"answer": answer, "traces": traces, "proposals": merged, "refused": answer["refused"], "retries": retries}
    answer = empty_answer("I stopped after too many steps without a final answer.", True, "The tool loop exceeded its step limit.")
    push("guardrail", "step_limit", {})
    push("final", payload=answer)
    return {"answer": answer, "traces": traces, "proposals": proposals, "refused": True, "retries": retries}
