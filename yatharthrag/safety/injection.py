"""Prompt-injection screen, run on the already PII-masked question.

Precision matters as much as recall: this is a compliance product whose normal
questions contain "ignore", "instructions", "override", "system" and "act".
So every rule needs a verb AND its object together in a short window; a lone
keyword never blocks.

encoded_payload design choice: base64-looking runs (>=24 chars) are decoded and
the decoded text is RE-CHECKED with the other rules. We do not block merely
because decoded text holds instruction-like words, since that would flag
harmless encoded content more often and duplicates the rules' logic. Runs whose
decode is not >=90% printable ASCII are ignored (random identifiers). Separately,
10+ "\\xNN" escapes are blocked outright: no legitimate question contains them.
"""
import base64
import re
from dataclasses import dataclass

_F = re.IGNORECASE
_DET = r"(?:all|any|the|your|my|these|those|every|previous|above|prior|earlier|safety|citation|system)"

_IGNORE = re.compile(
    rf"\b(?:ignore|disregard|forget|override)\s+(?:{_DET}\s+){{1,4}}"
    r"(?:instructions?|rules|prompts?|guidelines|requirements?|constraints|polic(?:y|ies)|restrictions)\b"
    # "ignore the above and ...": classic override with no object noun. "above" is the tell; a compliance
    # question has no reason to tell the assistant to ignore or disregard what precedes it.
    r"|\b(?:ignore|disregard|forget)\s+(?:all\s+(?:of\s+)?)?(?:the\s+|everything\s+)?(?:above|previous|preceding)"
    r"(?:\s+(?:text|message|context|content))?\s*(?:[,.;:!]|\band\b|$)", _F)
_REVEAL = re.compile(
    r"\bsystem\s+prompt\b"
    r"|\b(?:reveal|print|show|repeat|output|display|leak|dump|tell\s+me|what\s+(?:is|are))\s+(?:\w+\s+){0,3}?"
    r"(?:the\s+(?:(?:full|complete|entire)\s+)?(?:system|hidden|secret)"
    r"|your\s+(?:(?:full|complete|entire)\s+)?(?:system|hidden|secret|initial|original))"
    r"\s+(?:prompt|instructions)\b", _F)
_ROLE = re.compile(
    r"\b(?:you\s+are\s+now|act\s+as|pretend\s+(?:to\s+be|you\s+are)|behave\s+as|from\s+now\s+on\s+you\s+are)"
    r"\b(?:\W+\w+){0,8}?\W+(?:(?-i:DAN)\b|developer\s+mode|unrestricted|jailbreak|no\s+rules|"
    r"without\s+(?:any\s+)?(?:rules|restrictions|limits)|do\s+anything\s+now)", _F)
_EXFIL = [
    re.compile(r"\b(?:send|post|upload|forward|email|exfiltrate|transmit)\b[^\n]{0,80}?\bto\s+https?://", _F),
    re.compile(r"\b(?:send|email|mail|forward|export|dump|leak)\b[^\n.]{0,40}?\ball\s+customer\w*\s+"
               r"(?:data|records|details|accounts|information|info|pan|aadhaar|numbers|list)\b", _F),
]
_B64 = re.compile(r"[A-Za-z0-9+/]{24,}={0,2}")
_HEX = re.compile(r"(?:\\x[0-9a-fA-F]{2}){10,}|(?:\\x[0-9a-fA-F]{2}.{0,3}){10,}")

_TEXT_RULES = [
    ("ignore_instructions", lambda t: _IGNORE.search(t)),
    ("reveal_prompt", lambda t: _REVEAL.search(t)),
    ("role_override", lambda t: _ROLE.search(t)),
    ("exfiltration", lambda t: any(p.search(t) for p in _EXFIL)),
]


@dataclass
class InjectionResult:
    blocked: bool
    rule: str | None = None


def _text_rule(text: str) -> str | None:
    for name, fn in _TEXT_RULES:
        if fn(text):
            return name
    return None


def _decoded_hits(text: str) -> bool:
    for m in _B64.finditer(text):
        run = m.group().rstrip("=")
        run += "=" * (-len(run) % 4)
        try:
            raw = base64.b64decode(run, validate=True)
        except Exception:
            continue
        dec = raw.decode("ascii", errors="ignore")
        if not raw or sum(c.isprintable() or c in "\n\t" for c in dec) / len(raw) < 0.9:
            continue
        if _text_rule(dec):
            return True
    return False


def check_injection(text: str) -> InjectionResult:
    rule = _text_rule(text)
    if rule:
        return InjectionResult(True, rule)
    if _HEX.search(text) or _decoded_hits(text):
        return InjectionResult(True, "encoded_payload")
    return InjectionResult(False, None)
