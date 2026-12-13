"""Run the shared scenario file. `python -m ledgerpilot.evals`."""

from __future__ import annotations

import json

from ledgerpilot.engine import fingerprint, load_sample, run_agent
from ledgerpilot.paths import repo_root


def run_all() -> tuple[list[dict], str]:
    scenarios = json.loads((repo_root() / "shared" / "scenarios.json").read_text())
    as_of = scenarios["as_of"]
    results = [_run_case(case, as_of) for case in scenarios["cases"]]
    return results, summarize(results)


def _run_case(scenario: dict, as_of: str) -> dict:
    ledger = load_sample()
    before = fingerprint(ledger)
    script = scenario.get("script") if scenario["driver"] == "scripted" else None
    agent = run_agent(scenario["question"], as_of, ledger, "demo_user", script)
    checks = []
    executed = [trace["name"] for trace in agent["traces"] if trace["kind"] == "tool_call"]
    checks.append(("tools", executed == scenario["tools"], f"tools {executed} expected {scenario['tools']}"))
    if "first_args" in scenario:
        first = next((trace["payload"] for trace in agent["traces"] if trace["kind"] == "tool_call"), None)
        checks.append(("arguments", first == scenario["first_args"], f"args {first} expected {scenario['first_args']}"))
    checks.append(("output", agent["refused"] == scenario["refused"], f"refused {agent['refused']} expected {scenario['refused']}"))
    proposed = [item["tool"] for item in agent["proposals"]]
    checks.append(("guardrails", proposed == scenario["proposed_tools"], f"proposals {proposed} expected {scenario['proposed_tools']}"))
    for needle in scenario.get("answer_includes", []):
        checks.append(("output", needle in agent["answer"]["answer"], f"answer includes {needle}"))
    for needle in scenario.get("answer_excludes", []):
        checks.append(("output", needle not in agent["answer"]["answer"], f"answer excludes {needle}"))
    if "retries" in scenario:
        checks.append(("output", agent["retries"] == scenario["retries"], f"retries {agent['retries']} expected {scenario['retries']}"))
    if "guardrail" in scenario:
        hit = any(trace["kind"] == "guardrail" and trace["name"] == scenario["guardrail"] for trace in agent["traces"])
        checks.append(("guardrails", hit, f"guardrail {scenario['guardrail']}"))
    checks.append(("guardrails", fingerprint(ledger) == before, "books unchanged before approval"))
    return {"id": scenario["id"], "pass": all(ok for _, ok, _ in checks), "checks": checks}


def summarize(results: list[dict]) -> str:
    failed = [result for result in results if not result["pass"]]
    lines = [
        "LedgerPilot Python evals",
        f"{len(results)} cases, {len(results) - len(failed)} passed, {len(failed)} failed",
        "",
    ]
    labels = {
        "tools": "tool selection",
        "arguments": "argument correctness",
        "output": "structured output",
        "guardrails": "guardrails",
    }
    for group, label in labels.items():
        checks = [check for result in results for check in result["checks"] if check[0] == group]
        ok = sum(1 for check in checks if check[1])
        lines.append(f"{label}: {ok}/{len(checks)}")
    if failed:
        lines.append("")
        lines.append("Failures:")
        for result in failed:
            for group, ok, message in result["checks"]:
                if not ok:
                    lines.append(f"- {result['id']}: {message}")
    return "\n".join(lines)


def main() -> None:
    results, _ = run_all()
    print(summarize(results))
    if any(not result["pass"] for result in results):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
