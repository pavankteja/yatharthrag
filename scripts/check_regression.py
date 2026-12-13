"""Retrieval regression gate for CI.

  uv run python -m eval.run --retrieval-only --out-dir <dir>
  uv run python scripts/check_regression.py <dir>            # compares the newest *-retrieval.json in <dir>
  uv run python scripts/check_regression.py --write-baseline # recompute eval/baseline.json from eval/results/latest-retrieval.json

Fails (exit 1) if hit@5 of hybrid_rerank drops more than 0.05 below eval/baseline.json.
The baseline is always computed from a committed run, never typed."""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASELINE = ROOT / "eval" / "baseline.json"
LATEST = ROOT / "eval" / "results" / "latest-retrieval.json"
MODE = "hybrid_rerank"
TOLERANCE = 0.05


def hit5(run: dict) -> float:
    return float(run["ablation"][MODE]["hit@5"])


def write_baseline() -> None:
    run = json.loads(LATEST.read_text(encoding="utf-8"))
    BASELINE.write_text(json.dumps({
        "mode": MODE, "hit@5": hit5(run), "tolerance": TOLERANCE, "n": run["ablation"][MODE]["n"],
        "from": "eval/results/latest-retrieval.json", "run_at": run["run_at"], "git_commit": run["git_commit"],
    }, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {BASELINE.relative_to(ROOT)}: {MODE} hit@5 = {hit5(run)}")


def check(out_dir: Path) -> int:
    runs = sorted(out_dir.glob("*-retrieval.json"))
    if not runs:
        print(f"no *-retrieval.json in {out_dir}")
        return 2
    base = json.loads(BASELINE.read_text(encoding="utf-8"))
    cur = hit5(json.loads(runs[-1].read_text(encoding="utf-8")))
    floor = base["hit@5"] - base.get("tolerance", TOLERANCE)
    ok = cur >= floor
    print(f"{MODE} hit@5: current {cur:.4f}, baseline {base['hit@5']:.4f}, floor {floor:.4f} -> {'OK' if ok else 'REGRESSION'}")
    return 0 if ok else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("out_dir", nargs="?", type=Path)
    ap.add_argument("--write-baseline", action="store_true")
    a = ap.parse_args()
    if a.write_baseline:
        write_baseline()
    elif a.out_dir:
        sys.exit(check(a.out_dir))
    else:
        ap.error("give the eval output directory or --write-baseline")
