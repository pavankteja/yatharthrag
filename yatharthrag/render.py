"""Render a PDF page to PNG with a chunk's bounding boxes highlighted (translucent teal fill + thin border)."""
from functools import lru_cache
from pathlib import Path

import pymupdf

ZOOM = 2.0
TEAL = (0.05, 0.58, 0.53)


def highlight_boxes(chunk, page: int, para: str | None = None) -> tuple:
    """Boxes to draw on `page`: the whole chunk's, or only the spans of `para` when given.

    Chunks without spans (old indexes) fall back to the whole chunk. Returns () if `para` has no box there.
    """
    if para not in (None, "-") and chunk.spans:
        return tuple(tuple(s.bbox) for s in chunk.spans if s.para == para and s.page == page and s.bbox)
    return tuple(tuple(b) for b in chunk.bboxes.get(page, []))


@lru_cache(maxsize=64)
def render_page_png(pdf_path: str, page: int, bboxes: tuple = ()) -> bytes | None:
    """PNG bytes of 1-based `page` at 2x zoom with `bboxes` (PDF-point coords) drawn on it.

    Returns None when the page does not exist. Cached (LRU 64) on (path, page, bboxes).
    """
    with pymupdf.open(pdf_path) as doc:
        if page < 1 or page > len(doc):
            return None
        pg = doc[page - 1]
        for x0, y0, x1, y1 in bboxes:
            r = pymupdf.Rect(x0, y0, x1, y1)
            pg.draw_rect(r, color=None, fill=TEAL, fill_opacity=0.25)
            pg.draw_rect(r, color=TEAL, fill=None, width=0.75, stroke_opacity=0.9)
        return pg.get_pixmap(matrix=pymupdf.Matrix(ZOOM, ZOOM)).tobytes("png")


@lru_cache(maxsize=64)
def pdf_page_count(pdf_path: str) -> int:
    with pymupdf.open(pdf_path) as doc:
        return len(doc)


def is_pdf(path: str | Path) -> bool:
    return str(path).lower().endswith(".pdf")
