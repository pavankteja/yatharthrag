from typing import Literal

from pydantic import BaseModel

Collection = Literal["regulatory", "public"]
BBox = tuple[float, float, float, float]


class Block(BaseModel):
    doc_id: str
    page: int
    text: str
    bbox: BBox | None = None
    para: str | None = None


class Span(BaseModel):
    """One source block inside Chunk.text: chunk.text[start:end] is the block text."""
    para: str | None = None
    page: int
    bbox: BBox | None = None
    start: int
    end: int


class Chunk(BaseModel):
    chunk_id: str
    doc_id: str
    title: str
    collection: Collection
    text: str
    page_start: int
    page_end: int
    paras: list[str]
    bboxes: dict[int, list[BBox]]
    spans: list[Span] = []  # every block (overlap and fresh) in text order; empty for old indexes

    @property
    def label(self) -> str:
        """Single source of citation labels: [doc ¶para p.page]."""
        para = self.paras[0] if self.paras else "-"
        return f"[{self.doc_id} ¶{para} p.{self.page_start}]"
