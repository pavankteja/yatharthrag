"""Sources, chunks and the highlighted page image."""
import json
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from api.deps import AppState, User, can_access, current_user, get_state
from yatharthrag.render import highlight_boxes, is_pdf, pdf_page_count, render_page_png

router = APIRouter(prefix="/v1", tags=["sources"])


def _path(state: AppState, src: dict) -> Path:
    return state.root / src["path"]


def _doc(state: AppState, doc_id: str) -> dict:
    for s in state.sources:
        if s["doc_id"] == doc_id:
            return s
    raise HTTPException(404, "unknown document")


def _manifest_sha(state: AppState) -> dict[str, str]:
    p = Path(state.pipeline.settings.index_dir) / "manifest.json"
    try:
        return {d["doc_id"]: d.get("sha256") for d in json.loads(p.read_text(encoding="utf-8"))["docs"]}
    except (OSError, ValueError, KeyError):
        return {}


@router.get("/sources")
def list_sources(user: User = Depends(current_user), state: AppState = Depends(get_state)):
    out = []
    sha = _manifest_sha(state)
    for s in state.sources:
        if not can_access(user, s["collection"]):
            continue
        p = _path(state, s)
        pages = pdf_page_count(str(p)) if is_pdf(p) and p.exists() else 1
        out.append({"doc_id": s["doc_id"], "title": s["title"], "collection": s["collection"],
                    "version_date": s.get("version_date"), "pages": pages,
                    "chunks": state.chunk_counts.get(s["doc_id"], 0), "url": s.get("url"),
                    "sha256": s.get("sha256") or sha.get(s["doc_id"]),
                    "fetched": s.get("fetched")})
    return out


@router.get("/sources/{doc_id}/pages/{page}.png", response_class=Response,
            responses={200: {"content": {"image/png": {}}}})
def page_png(doc_id: str, page: int, chunk_id: str | None = Query(None),
             para: str | None = Query(None), user: User = Depends(current_user),
             state: AppState = Depends(get_state)):
    """PNG of a PDF page (2x) with the chunk's boxes on that page highlighted (only `para`'s when given)."""
    src = _doc(state, doc_id)
    if not can_access(user, src["collection"]):
        raise HTTPException(404, "unknown document")  # 404 not 403: ids must not be enumerable
    path = _path(state, src)
    if not is_pdf(path) or not path.exists():
        raise HTTPException(404, "no page image for this document")
    boxes: tuple = ()
    if chunk_id is not None:
        chunk = state.chunks.get(chunk_id)
        if chunk is None or chunk.doc_id != doc_id:
            raise HTTPException(404, "chunk not found in this document")
        if page not in chunk.bboxes:
            raise HTTPException(404, "chunk is not on this page")
        boxes = highlight_boxes(chunk, page, para)
        if para is not None and not boxes:
            raise HTTPException(404, "paragraph not found on this page of the chunk")
    png = render_page_png(str(path), page, boxes)
    if png is None:
        raise HTTPException(404, "page out of range")
    return Response(png, media_type="image/png", headers={"Cache-Control": "private, max-age=3600"})


@router.get("/chunks/{chunk_id:path}")
def get_chunk(chunk_id: str, user: User = Depends(current_user), state: AppState = Depends(get_state)):
    chunk = state.chunks.get(chunk_id)
    if chunk is None:
        raise HTTPException(404, "unknown chunk")
    if not can_access(user, chunk.collection):
        raise HTTPException(404, "unknown chunk")
    return {"chunk_id": chunk.chunk_id, "text": chunk.text, "doc_id": chunk.doc_id, "title": chunk.title,
            "collection": chunk.collection, "page_start": chunk.page_start, "page_end": chunk.page_end,
            "para_ids": chunk.paras, "label": chunk.label}
