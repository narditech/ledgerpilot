from ledgerpilot.engine import CONTRACT
from ledgerpilot.mcp_server import mcp, registered_tool_names


def test_mcp_tools_match_contract():
    registered = {tool.name for tool in mcp._tool_manager.list_tools()}
    expected = [tool["name"] for tool in CONTRACT["tools"]]
    assert registered == set(expected)
    assert registered_tool_names() == expected
