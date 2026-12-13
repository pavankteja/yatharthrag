import re

from yatharthrag.types import Block, Chunk, Span

_TOP = re.compile(r"^[^(]*")


def _top(para: str | None) -> str | None:
    """Top-level paragraph id: "5.1(a)" -> "5.1"."""
    return _TOP.match(para).group(0) if para else None


def _tokens(text: str) -> int:
    return len(text.split())


def chunk_blocks(
    blocks: list[Block],
    doc_id: str,
    title: str,
    collection: str,
    target_tokens: int = 500,
    overlap: float = 0.15,
) -> list[Chunk]:
    """Greedy-pack blocks into ~target_tokens chunks, preferring breaks at top-level para changes.

    The next chunk starts with trailing blocks worth >= overlap * target_tokens of the previous one.
    """
    chunks: list[Chunk] = []

    def emit(group: list[Block], n_overlap: int) -> None:
        # Provenance (page_start, paras[0], bboxes) describes the FRESH blocks, so the citation
        # label and highlight point at the new content; overlap paras are listed after them.
        fresh_blocks = group[n_overlap:]
        paras: list[str] = []
        bboxes: dict[int, list] = {}
        for b in fresh_blocks:
            if b.para and b.para not in paras:
                paras.append(b.para)
            if b.bbox is not None:
                bboxes.setdefault(b.page, []).append(tuple(b.bbox))
        for b in group[:n_overlap]:
            if b.para and b.para not in paras:
                paras.append(b.para)
        spans: list[Span] = []
        pos = 0
        for b in group:  # text is " ".join(block texts), so offsets advance by len + 1
            spans.append(Span(para=b.para, page=b.page, bbox=tuple(b.bbox) if b.bbox is not None else None,
                              start=pos, end=pos + len(b.text)))
            pos += len(b.text) + 1
        chunks.append(
            Chunk(
                chunk_id=f"{doc_id}-{len(chunks):04d}",
                doc_id=doc_id,
                title=title,
                collection=collection,
                text=" ".join(b.text for b in group),
                page_start=fresh_blocks[0].page,
                page_end=group[-1].page,
                paras=paras,
                bboxes=bboxes,
                spans=spans,
            )
        )

    def carry(group: list[Block]) -> list[Block]:
        out: list[Block] = []
        total = 0
        for b in reversed(group[1:]):  # never carry the whole chunk, or we cannot progress
            out.insert(0, b)
            total += _tokens(b.text)
            if total >= overlap * target_tokens:
                break
        return out

    cur: list[Block] = []
    size = 0
    fresh = 0  # blocks in `cur` that are new (not carried-over overlap)
    for b in blocks:
        n = _tokens(b.text)
        new_para = bool(cur) and fresh > 0 and _top(b.para) != _top(cur[-1].para)
        # break at a para boundary once the chunk is >= 60% full, or hard-break when it overflows
        if fresh > 0 and (size + n > target_tokens or (new_para and size >= 0.6 * target_tokens)):
            emit(cur, len(cur) - fresh)
            cur = carry(cur)
            size = sum(_tokens(x.text) for x in cur)
            fresh = 0
        cur.append(b)
        size += n
        fresh += 1
    if fresh > 0:
        emit(cur, len(cur) - fresh)
    return chunks
