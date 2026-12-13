"""Parse RBI PDFs and SBI HTML pages into Blocks carrying page / paragraph / bbox provenance."""
import re
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path

import pymupdf

from yatharthrag.types import Block

_MARKER = re.compile(r"^\s*(\d+(?:\.\d+)*|\(\d{1,2}\)|\([a-z]{1,4}\))[.)]?\s")
_TOC_LEADER = re.compile(r"\.{4,}|…{2,}")
_ROMAN = re.compile(r"^(i{1,3}|iv|v|vi{0,3}|ix|x{1,3}[ivx]*)[a-z]?$")
# top-level numbers may only advance by a small step; this rejects years, footnote
# numbers (which restart at 1 on each page) and stray figures like "10 days".
_MAX_STEP = 3


class _ParaTracker:
    """Tracks the current paragraph id, e.g. "5.1" then "5.1(a)" or "6(1)(i)"."""

    def __init__(self) -> None:
        self.top: str | None = None
        self.subs: list[tuple[int, str]] = []  # (level, "(a)"); level 1=digit, 2=alpha, 3=roman
        self.last: dict[int, str] = {}  # last accepted marker per level under the current parent

    @property
    def para(self) -> str | None:
        if self.top is None:
            return None
        return self.top + "".join(s for _, s in self.subs)

    def _major(self) -> int:
        return int(self.top.split(".")[0]) if self.top else 0

    def feed(self, text: str) -> None:
        m = _MARKER.match(text)
        if not m:
            return
        token = m.group(1)
        if token.startswith("("):
            self._sub(token)
            return
        major = int(token.split(".")[0])
        dotted = "." in token
        terminated = text.lstrip()[len(token) : len(token) + 1] in (".", ")")
        if not (dotted or terminated):  # "16 The bank" is more likely a figure than a para
            return
        if self.top is None:
            ok = major <= _MAX_STEP
        else:
            ok = self._major() <= major <= self._major() + _MAX_STEP
        if ok:
            self.top, self.subs, self.last = token, [], {}

    def _sub(self, token: str) -> None:
        if self.top is None:
            return
        inner = token[1:-1]
        if inner.isdigit():
            level = 1
        elif _ROMAN.match(inner) and not (inner == "i" and self._last_alpha() == "h"):
            level = 3
        else:
            level = 2
        # a stray "(3)" / "(a)" from a footnote, table or quoted text must not relabel what follows
        if not _continues(level, self.last.get(level), inner):
            return
        self.subs = [s for s in self.subs if s[0] < level] + [(level, token)]
        self.last = {lvl: v for lvl, v in self.last.items() if lvl <= level}
        self.last[level] = inner

    def _last_alpha(self) -> str | None:
        for lvl, s in reversed(self.subs):
            if lvl == 2:
                return s[1:-1]
        return None


_ROMANS = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv",
           "xv", "xvi", "xvii", "xviii", "xix", "xx", "xxi", "xxii", "xxiii", "xxiv", "xxv"]


def _split_suffix(inner: str, level: int) -> tuple[str, str]:
    """'ixa' -> ('ix', 'a'): inserted items like (ixa) follow (ix)."""
    if level == 3 and inner not in _ROMANS and inner[:-1] in _ROMANS:
        return inner[:-1], inner[-1]
    return inner, ""


def _ordinal(base: str, level: int) -> int | None:
    if level == 1:
        return int(base)
    if level == 2:
        return ord(base) - 96 if len(base) == 1 else None
    return _ROMANS.index(base) + 1 if base in _ROMANS else None


def _continues(level: int, prev: str | None, inner: str) -> bool:
    """True if `inner` starts the sequence at this level or follows `prev` (next item or inserted 'ixa')."""
    base, suffix = _split_suffix(inner, level)
    cur = _ordinal(base, level)
    if cur is None:
        return False
    if prev is None:
        return cur == 1 and not suffix
    pbase, psuffix = _split_suffix(prev, level)
    p = _ordinal(pbase, level)
    if p is None:
        return False
    if suffix:  # inserted item: same base after bare base, or next suffix letter
        return cur == p and ord(suffix) == (ord(psuffix) + 1 if psuffix else ord("a"))
    return cur == p + 1


def _is_latin(text: str) -> bool:
    """False for blocks where under half the letters are ASCII (garbled Devanagari covers etc.)."""
    letters = [c for c in text if c.isalpha()]
    return not letters or sum(c.isascii() for c in letters) / len(letters) >= 0.5


_DEVANAGARI = re.compile(r"[ऀ-ॿ]")


def _strip_mixed_script(text: str) -> str:
    """Bilingual cover blocks (Hindi + English): drop only the tokens that contain Devanagari."""
    if not _DEVANAGARI.search(text):
        return text
    return " ".join(w for w in text.split() if not _DEVANAGARI.search(w))


def _normalise(text: str) -> str:
    return re.sub(r"\d+", "#", re.sub(r"\s+", " ", text)).strip()


def parse_pdf(path: Path, doc_id: str) -> list[Block]:
    doc = pymupdf.open(path)
    raw: list[tuple[int, str, tuple]] = []
    for pno, page in enumerate(doc, start=1):
        for b in page.get_text("blocks"):
            if b[6] != 0:  # image block
                continue
            text = _strip_mixed_script(re.sub(r"\s+", " ", b[4]).strip())
            if not text or text.isdigit() or _TOC_LEADER.search(text) or not _is_latin(text):
                continue
            raw.append((pno, text, (b[0], b[1], b[2], b[3])))

    # running headers / footers: same normalised text on more than half of the pages
    pages_with: Counter[str] = Counter()
    for pno, norm in {(p, _normalise(t)) for p, t, _ in raw}:
        pages_with[norm] += 1
    # (needs >= 3 pages: on a 1-page doc every line would be "repeated")
    repeated = {n for n, c in pages_with.items() if c > len(doc) / 2} if len(doc) >= 3 else set()

    tracker = _ParaTracker()
    blocks: list[Block] = []
    for pno, text, bbox in raw:
        if _normalise(text) in repeated:
            continue
        tracker.feed(text)
        blocks.append(Block(doc_id=doc_id, page=pno, text=text, bbox=bbox, para=tracker.para))
    return blocks


class _HTMLBlocks(HTMLParser):
    _SKIP = {"script", "style", "nav", "header", "footer", "form", "select"}
    _EMIT = {"p", "li", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.items: list[tuple[str, bool]] = []  # (text, is_heading)
        self.clauses: set[int] = set()  # indexes of items that open a top-level clause (li.cont-text-li)
        self._clause_next = False
        self._skip_depth = 0
        self._tag: str | None = None
        self._buf: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in self._SKIP:
            self._skip_depth += 1
        elif tag in self._EMIT and not self._skip_depth:
            self._flush()
            self._tag = tag
            if tag == "li" and "cont-text-li" in (dict(attrs).get("class") or ""):
                self._clause_next = True

    def handle_endtag(self, tag):
        if tag in self._SKIP:
            self._skip_depth = max(0, self._skip_depth - 1)
        elif tag == self._tag:
            self._flush()

    def handle_data(self, data):
        if self._tag and not self._skip_depth:
            self._buf.append(data)

    def _flush(self):
        text = re.sub(r"\s+", " ", "".join(self._buf)).strip()
        if text and self._tag:
            # only h3-h6 open a Q section: h1/h2 on SBI pages are page chrome ("Get a Callback", site title)
            if self._clause_next:
                self.clauses.add(len(self.items))
            self.items.append((text, self._tag in ("h3", "h4", "h5", "h6")))
        self._buf, self._tag = [], None
        self._clause_next = False

    def close(self):
        super().close()
        self._flush()


_FAQ_START = re.compile(r"^frequently asked questions", re.I)
_PAGE_END = re.compile(r"^last updated on", re.I)
_NOTICE = re.compile(r"^(the contents have been translated|as the translated content)", re.I)


def _main_content(items, clauses):
    """Trim SBI page chrome. Returns (items, clause indexes shifted to match).

    FAQ pages: drop everything before the 'Frequently Asked Questions' heading. Other pages:
    drop breadcrumb / title / menu lines before the first h3+ heading (the content pane's title).
    Both: drop everything after 'Last Updated On' and the machine-translation notice."""
    offset = 0
    start = next((i + 1 for i, (t, _) in enumerate(items) if _FAQ_START.match(t)), None)
    if start is None:
        start = next((i for i, (_, h) in enumerate(items) if h), 0)
    items, offset = items[start:], start
    for i, (text, _) in enumerate(items):
        if _PAGE_END.match(text):
            items = items[: i + 1]
            break
    keep = [i for i, it in enumerate(items) if not _NOTICE.match(it[0])]
    shifted = {keep.index(c - offset) for c in clauses if 0 <= c - offset < len(items) and (c - offset) in keep}
    return [items[i] for i in keep], shifted


def parse_html(path: Path, doc_id: str) -> list[Block]:
    """FAQ pages get Q ids (one per question heading). Pages without question headings but with
    clause lists (SBI terms and conditions) get P ids, one per top-level clause."""
    parser = _HTMLBlocks()
    parser.feed(Path(path).read_text(encoding="utf-8", errors="replace"))
    parser.close()
    items, clauses = _main_content(parser.items, parser.clauses)
    blocks: list[Block] = []
    n = 0
    for idx, (text, is_heading) in enumerate(items):
        if clauses:
            n += idx in clauses
            para = f"P{n}" if n else None
        else:
            n += is_heading
            para = f"Q{n}" if n else None
        blocks.append(Block(doc_id=doc_id, page=1, text=text, bbox=None, para=para))
    return blocks
