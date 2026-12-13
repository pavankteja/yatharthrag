"""Move RBI PDFs downloaded by hand from ~/Downloads into data/raw/rbi/.

rbidocs.rbi.org.in serves a JavaScript bot check to scripted clients, so the
PDFs are downloaded in a normal browser and collected here by file name.

Usage: uv run python scripts/collect_rbi_pdfs.py [--downloads PATH]
"""

import argparse
import hashlib
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "scripts" / "rbi_sources.tsv"
DEST = ROOT / "data" / "raw" / "rbi"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--downloads", type=Path, default=Path.home() / "Downloads")
    args = ap.parse_args()
    DEST.mkdir(parents=True, exist_ok=True)
    missing = []
    for line in SOURCES.read_text().splitlines():
        doc_id, url = line.split("\t")
        name = url.rsplit("/", 1)[1]
        # browsers may lower-case the extension, add " (1)", or the user may prefix "1_"
        stem = Path(name).stem.upper()
        candidates = [p for p in args.downloads.iterdir()
                      if p.suffix.lower() == ".pdf"
                      and (p.stem.upper().startswith(stem) or p.stem.upper().split("_", 1)[-1].startswith(stem))]
        target = DEST / f"{doc_id}.pdf"
        if target.exists() and target.read_bytes()[:5] == b"%PDF-":
            print(f"ok      {doc_id} (already present)")
            continue
        if not candidates:
            missing.append((doc_id, url))
            continue
        src = max(candidates, key=lambda p: p.stat().st_mtime)
        if src.read_bytes()[:5] != b"%PDF-":
            print(f"BAD     {doc_id}: {src.name} is not a PDF")
            missing.append((doc_id, url))
            continue
        shutil.move(str(src), target)
        sha = hashlib.sha256(target.read_bytes()).hexdigest()[:12]
        print(f"moved   {doc_id} <- {src.name} ({target.stat().st_size // 1024} KB, sha256 {sha})")
    for doc_id, url in missing:
        print(f"MISSING {doc_id}: {url}")


if __name__ == "__main__":
    main()
