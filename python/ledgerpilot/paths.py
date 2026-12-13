from pathlib import Path


def repo_root() -> Path:
    here = Path(__file__).resolve()
    for parent in here.parents:
        if (parent / "shared" / "scenarios.json").exists():
            return parent
    raise FileNotFoundError("shared/scenarios.json")
