"""Ingest CLI: uv run python -m yatharthrag.ingest [--chunk-tokens 500]"""
import argparse
import hashlib
import json
import time
from datetime import datetime, timezone
from pathlib import Path

from yatharthrag.config import ROOT, get_settings
from yatharthrag.index import build_index
from yatharthrag.ingest.chunk import chunk_blocks
from yatharthrag.ingest.parse import parse_html, parse_pdf


def main() -> None:
    ap = argparse.ArgumentParser(prog="yatharthrag.ingest")
    ap.add_argument("--chunk-tokens", type=int, default=500)
    args = ap.parse_args()
    settings = get_settings()
    t0 = time.time()

    sources = json.loads((settings.data_dir / "sources.json").read_text(encoding="utf-8"))
    chunks, manifest_docs = [], []
    for s in sources:
        path = ROOT / s["path"]
        parse = parse_pdf if path.suffix.lower() == ".pdf" else parse_html
        blocks = parse(path, s["doc_id"])
        doc_chunks = chunk_blocks(blocks, s["doc_id"], s["title"], s["collection"], target_tokens=args.chunk_tokens)
        chunks.extend(doc_chunks)
        manifest_docs.append({
            "doc_id": s["doc_id"],
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "blocks": len(blocks),
            "chunks": len(doc_chunks),
        })

    index_dir = settings.index_dir if args.chunk_tokens == 500 else settings.index_dir / f"c{args.chunk_tokens}"
    build_index(chunks, index_dir)
    (index_dir / "manifest.json").write_text(json.dumps({
        "built_at": datetime.now(timezone.utc).isoformat(),
        "chunk_tokens": args.chunk_tokens,
        "docs": manifest_docs,
    }, indent=2), encoding="utf-8")

    print(f"{'doc_id':32} {'blocks':>7} {'chunks':>7}")
    for d in manifest_docs:
        print(f"{d['doc_id']:32} {d['blocks']:>7} {d['chunks']:>7}")
    print(f"{'TOTAL':32} {sum(d['blocks'] for d in manifest_docs):>7} {len(chunks):>7}")
    print(f"index written to {index_dir} in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
