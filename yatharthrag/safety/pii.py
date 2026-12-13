"""PII masking. Runs first on every question; only the masked text goes onward.

Spans in ``MaskResult.found`` refer to the ORIGINAL text. Replacement runs
right to left so earlier spans stay valid. IFSC codes are public, not masked.
Amounts (Rs / INR / rupee sign prefixes) and regulatory references are skipped.
"""
import re
from dataclasses import dataclass, field

_D = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
    [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
    [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
    [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
    [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
]
_P = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
    [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
    [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
    [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
]
_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9]


def verhoeff_valid(number: str) -> bool:
    c = 0
    for i, ch in enumerate(reversed(number)):
        c = _D[c][_P[i % 8][int(ch)]]
    return c == 0


def verhoeff_check_digit(digits: str) -> str:
    c = 0
    for i, ch in enumerate(reversed(digits)):
        c = _D[c][_P[(i + 1) % 8][int(ch)]]
    return str(_INV[c])


@dataclass
class MaskResult:
    text: str
    found: list[dict] = field(default_factory=list)


_AADHAAR = re.compile(r"(?<![\d-])([2-9]\d{3})([ -]?)(\d{4})\2(\d{4})(?![\d-])")
# A labelled Aadhaar is masked even when it fails the checksum (typos, test values).
_AADHAAR_LABELLED = re.compile(
    r"(?i:\b(?:aadhaar|aadhar|uidai|uid))\b[^\d\n]{0,12}?(?<![\d-])(\d{4})([ -]?)(\d{4})\2(\d{4})(?![\d-])")
_PAN = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")
_ACCOUNT = re.compile(r"(?i:\ba/c|\bacct|\baccount)\b([^\d\n]{0,20}?)(?<![\d-])(\d{9,18})(?![\d-])")
_EMAIL = re.compile(r"\b[\w.+-]+@([\w-]+(?:\.[\w-]+)+)\b")
_MOBILE = re.compile(r"(?<![\d/-])(?:\+91[\s-]?)?[6-9]\d{9}(?![\d/-])")
_AMOUNT_PREFIX = re.compile(r"(?i)(?:rs\.?|inr|₹|rupees)\s*$")


_LIMIT_BEFORE = re.compile(r"(?i)limit\s+of\s*$")
_UNIT_AFTER = re.compile(r"(?i)\s*(?:per\s+day|lakh|crore)")


def _is_amount(text: str, start: int) -> bool:
    return bool(_AMOUNT_PREFIX.search(text[max(0, start - 10):start]))


def mask_pii(text: str) -> MaskResult:
    hits: list[tuple[int, int, str, str]] = []  # start, end, type, replacement

    def add(s, e, typ, rep):
        if any(s < e2 and e > s2 for s2, e2, _, _ in hits):
            return
        hits.append((s, e, typ, rep))

    for m in _AADHAAR_LABELLED.finditer(text):
        s = m.start(1)
        if _is_amount(text, s) or _LIMIT_BEFORE.search(text[max(0, s - 12):s])                 or _UNIT_AFTER.match(text, m.end()):
            continue
        add(s, m.end(), "AADHAAR", "XXXX-XXXX-" + m.group(4))
    for m in _AADHAAR.finditer(text):
        digits = m.group(1) + m.group(3) + m.group(4)
        if not _is_amount(text, m.start()) and verhoeff_valid(digits):
            add(m.start(), m.end(), "AADHAAR", "XXXX-XXXX-" + digits[-4:])
    for m in _PAN.finditer(text):
        add(m.start(), m.end(), "PAN", "XXXXX****" + m.group()[-1])
    for m in _ACCOUNT.finditer(text):
        s = m.start(2)
        if _is_amount(text, s) or _AMOUNT_PREFIX.search(m.group(1)):
            continue
        n = m.group(2)
        add(s, m.end(2), "ACCOUNT", "X" * (len(n) - 4) + n[-4:])
    for m in _EMAIL.finditer(text):
        add(m.start(), m.end(), "EMAIL", "***@" + m.group(1))
    for m in _MOBILE.finditer(text):
        if _is_amount(text, m.start()):
            continue
        add(m.start(), m.end(), "MOBILE", "XXXXXX" + m.group()[-4:])

    hits.sort()
    out = text
    for s, e, _, rep in reversed(hits):
        out = out[:s] + rep + out[e:]
    return MaskResult(out, [{"type": t, "span": (s, e)} for s, e, t, _ in hits])
