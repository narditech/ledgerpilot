import sys

from ledgerpilot.evals import main as evals_main

if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "mcp":
        from ledgerpilot.mcp_server import main as mcp_main

        mcp_main()
    else:
        evals_main()
