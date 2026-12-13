"""Stdio MCP server for Claude Desktop and Cursor.

Writes wait for the MCP client's own approval prompt. The web app's harness
blocks those same tools and stores a proposal instead.
"""

from __future__ import annotations

import json
import os

from mcp.server.mcpserver import MCPServer

from ledgerpilot.engine import CONTRACT, dispatch, load_sample

mcp = MCPServer("ledgerpilot")
LEDGER = load_sample()
USER_ID = os.environ.get("LEDGERPILOT_USER_ID", "demo_user")


def _call(name: str, args: dict) -> str:
    return json.dumps(dispatch(LEDGER, USER_ID, name, args))


@mcp.tool()
def list_transactions(date_from: str | None = None, date_to: str | None = None, limit: int | None = None) -> str:
    """List recent transactions for the signed-in business. Amounts are integer cents. Expenses are negative."""
    args = {key: value for key, value in {"date_from": date_from, "date_to": date_to, "limit": limit}.items() if value is not None}
    return _call("list_transactions", args)


@mcp.tool()
def search_transactions(
    query: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    category: str | None = None,
    direction: str | None = None,
    limit: int | None = None,
) -> str:
    """Search transactions by description text and optional date, category, and direction filters."""
    args = {
        key: value
        for key, value in {
            "query": query,
            "date_from": date_from,
            "date_to": date_to,
            "category": category,
            "direction": direction,
            "limit": limit,
        }.items()
        if value is not None
    }
    return _call("search_transactions", args)


@mcp.tool()
def get_overdue_invoices(as_of: str) -> str:
    """List open invoices whose due date is before the as_of date."""
    return _call("get_overdue_invoices", {"as_of": as_of})


@mcp.tool()
def list_invoices(status: str | None = None) -> str:
    """List invoices. Filter by status when the question names one."""
    return _call("list_invoices", {"status": status} if status else {})


@mcp.tool()
def get_summary(date_from: str, date_to: str) -> str:
    """Sum money in, money out, and totals by category for an inclusive date range."""
    return _call("get_summary", {"date_from": date_from, "date_to": date_to})


@mcp.tool()
def suggest_categories(date_from: str, date_to: str) -> str:
    """Suggest categories for uncategorized expenses in a date range using vendor rules. Does not write."""
    return _call("suggest_categories", {"date_from": date_from, "date_to": date_to})


@mcp.tool()
def propose_reconciliation(as_of: str | None = None) -> str:
    """Propose matches between income transactions and open invoices. Does not write."""
    return _call("propose_reconciliation", {"as_of": as_of} if as_of else {})


@mcp.tool()
def categorize_transactions(assignments: list[dict]) -> str:
    """Assign categories to transactions. This writes books and must only run after a person approves."""
    return _call("categorize_transactions", {"assignments": assignments})


@mcp.tool()
def apply_reconciliation(matches: list[dict]) -> str:
    """Mark matched invoices paid and confirm the links. This writes books and must only run after a person approves."""
    return _call("apply_reconciliation", {"matches": matches})


def registered_tool_names() -> list[str]:
    return [tool["name"] for tool in CONTRACT["tools"]]


def main() -> None:
    mcp.run(transport="stdio")


if __name__ == "__main__":
    main()
