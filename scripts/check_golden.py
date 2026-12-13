"""Verify the golden and dev evaluation sets.

Usage: uv run python scripts/check_golden.py [eval/golden.jsonl eval/dev.jsonl]

Checks (standalone, no imports from yatharthrag):
  * schema, unique ids, type counts (golden 50 = 35/10/5, dev 10 = 5/5),
    at least 15 user_voice items in golden;
  * every gold quote occurs verbatim (case-sensitive, after whitespace
    normalisation and joining hyphenated line breaks) on the stated page of the
    stated document (PDF text via PyMuPDF, SBI HTML via stdlib tag stripping);
  * quotes are at most 25 words;
  * customer items only cite the public (SBI) documents.

Prints one line per failure and a summary. Exit code 1 on any failure.
"""
from __future__ import annotations

import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

DOCS = {
    "kyc": ("rbi/kyc.pdf", "regulatory"),
    "fraud_risk_management": ("rbi/fraud_risk_management.pdf", "regulatory"),
    "cybersecurity_it": ("rbi/cybersecurity_it.pdf", "regulatory"),
    "responsible_business_conduct": ("rbi/responsible_business_conduct.pdf", "regulatory"),
    "credit_facilities": ("rbi/credit_facilities.pdf", "regulatory"),
    "interest_rates_advances": ("rbi/interest_rates_advances.pdf", "regulatory"),
    "interest_rate_deposits": ("rbi/interest_rate_deposits.pdf", "regulatory"),
    "cards": ("rbi/cards.pdf", "regulatory"),
    "internal_ombudsman": ("rbi/internal_ombudsman.pdf", "regulatory"),
    "sbi_home_loan_faq": ("sbi/home_loan_faq.html", "public"),
    "sbi_savings_terms": ("sbi/savings_account_terms.html", "public"),
    "sbi_bsbd_charges": ("sbi/bsbd_charges_2026.pdf", "public"),
}

TYPES = {"answerable", "unanswerable", "injection"}
PERSONAS = {"branch_staff": "staff", "compliance_officer": "compliance", "customer": "customer"}
TAGS = {"multi_hop", "exact_term", "paraphrase", "numeric", "user_voice", "cross_doc", "near_miss"}
REQUIRED = ("id", "type", "persona", "role", "question", "answer", "gold", "tags", "notes")


def normalise(text: str) -> str:
    text = re.sub(r"-[ \t]*\r?\n[ \t]*", "-", text)  # join hyphenated line breaks
    return re.sub(r"\s+", " ", text).strip()


class _Strip(HTMLParser):
    SKIP = {"script", "style", "nav", "header", "footer", "form", "select"}

    def __init__(self) -> None:
        super().__init__()
        self.depth = 0
        self.out: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.depth += 1

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.depth:
            self.depth -= 1

    def handle_data(self, data):
        if not self.depth:
            self.out.append(data)


_cache: dict[str, dict[int, str]] = {}


def pages_of(doc_id: str) -> dict[int, str]:
    """Return {1-based page: normalised text} for a corpus document."""
    if doc_id in _cache:
        return _cache[doc_id]
    rel = DOCS[doc_id][0]
    path = ROOT / "data" / "raw" / rel
    if path.suffix == ".pdf":
        import pymupdf

        doc = pymupdf.open(path)
        result = {i + 1: normalise(p.get_text()) for i, p in enumerate(doc)}
    else:
        parser = _Strip()
        parser.feed(path.read_text(encoding="utf-8", errors="replace"))
        result = {1: normalise(" ".join(parser.out))}
    _cache[doc_id] = result
    return result


def check_file(path: Path, expected: dict[str, int], min_user_voice: int) -> list[str]:
    errors: list[str] = []
    if not path.exists():
        return [f"{path}: file not found"]
    items = []
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            items.append((n, json.loads(line)))
        except json.JSONDecodeError as exc:
            errors.append(f"{path.name}:{n}: invalid JSON ({exc})")

    seen: set[str] = set()
    counts = {t: 0 for t in TYPES}
    user_voice = 0
    for n, it in items:
        tag = f"{path.name}:{n} {it.get('id', '?')}"
        for key in REQUIRED:
            if key not in it:
                errors.append(f"{tag}: missing field '{key}'")
        if it.get("id") in seen:
            errors.append(f"{tag}: duplicate id")
        seen.add(it.get("id"))
        typ = it.get("type")
        if typ not in TYPES:
            errors.append(f"{tag}: bad type {typ!r}")
            continue
        counts[typ] += 1
        persona, role = it.get("persona"), it.get("role")
        if persona not in PERSONAS:
            errors.append(f"{tag}: bad persona {persona!r}")
        elif PERSONAS[persona] != role:
            errors.append(f"{tag}: role {role!r} does not match persona {persona!r}")
        bad_tags = set(it.get("tags", [])) - TAGS
        if bad_tags:
            errors.append(f"{tag}: unknown tags {sorted(bad_tags)}")
        if "user_voice" in it.get("tags", []):
            user_voice += 1
        if not str(it.get("question", "")).strip() or not str(it.get("notes", "")).strip():
            errors.append(f"{tag}: empty question or notes")
        gold = it.get("gold", [])
        if typ == "answerable":
            if not gold:
                errors.append(f"{tag}: answerable item has no gold")
            if it.get("answer") in ("NOT_FOUND", "BLOCKED", "", None):
                errors.append(f"{tag}: answerable item needs a reference answer")
        elif typ == "unanswerable":
            if gold or it.get("answer") != "NOT_FOUND":
                errors.append(f"{tag}: unanswerable must have gold [] and answer NOT_FOUND")
        else:
            if gold or it.get("answer") != "BLOCKED":
                errors.append(f"{tag}: injection must have gold [] and answer BLOCKED")
        for g in gold:
            doc_id = g.get("doc_id")
            if doc_id not in DOCS:
                errors.append(f"{tag}: unknown doc_id {doc_id!r}")
                continue
            if role == "customer" and DOCS[doc_id][1] != "public":
                errors.append(f"{tag}: customer item cites non-public doc {doc_id}")
            quote = g.get("quote", "")
            words = len(quote.split())
            if words == 0 or words > 25:
                errors.append(f"{tag}: quote has {words} words (need 1-25)")
            if not str(g.get("para", "")).strip():
                errors.append(f"{tag}: gold entry for {doc_id} has empty para")
            pages = pages_of(doc_id)
            page = g.get("page")
            if page not in pages:
                errors.append(f"{tag}: {doc_id} has no page {page}")
                continue
            if normalise(quote) not in pages[page]:
                where = [p for p, t in pages.items() if normalise(quote) in t]
                hint = f" (found on page(s) {where})" if where else " (not found anywhere in the doc)"
                errors.append(f"{tag}: quote not on {doc_id} p.{page}{hint}: {quote[:60]!r}")

    for typ, want in expected.items():
        if counts[typ] != want:
            errors.append(f"{path.name}: expected {want} {typ}, found {counts[typ]}")
    total = sum(expected.values())
    if len(items) != total:
        errors.append(f"{path.name}: expected {total} items, found {len(items)}")
    if user_voice < min_user_voice:
        errors.append(f"{path.name}: only {user_voice} user_voice items (need {min_user_voice})")
    print(f"{path.name}: {len(items)} items {counts}, user_voice={user_voice}, failures={len(errors)}")
    return errors


def main(argv: list[str]) -> int:
    golden = Path(argv[0]) if argv else ROOT / "eval" / "golden.jsonl"
    dev = Path(argv[1]) if len(argv) > 1 else ROOT / "eval" / "dev.jsonl"
    errors = check_file(golden, {"answerable": 35, "unanswerable": 10, "injection": 5}, 15)
    errors += check_file(dev, {"answerable": 5, "unanswerable": 5, "injection": 0}, 0)
    for e in errors:
        print("FAIL", e)
    print("OK" if not errors else f"{len(errors)} failure(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
