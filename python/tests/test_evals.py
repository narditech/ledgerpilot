from ledgerpilot.evals import run_all


def test_shared_scenarios_pass():
    results, summary = run_all()
    failed = [result["id"] for result in results if not result["pass"]]
    assert failed == [], summary
