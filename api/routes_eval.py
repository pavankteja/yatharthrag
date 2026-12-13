"""Eval reports, audit log and health."""
import importlib.util
import json
import logging
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query

from api.deps import AppState, get_state, require_roles
from yatharthrag.config import ROOT
from yatharthrag.llm import _secret, key_pool

router = APIRouter(prefix="/v1", tags=["ops"])
_staff = require_roles("staff", "compliance")
log = logging.getLogger("yatharthrag.api")
GOLDEN_FIELDS = ("question", "reference", "gold", "tags")


def _serve(state: AppState, name: str):
    p = state.eval_dir / name
    if not p.exists():
        raise HTTPException(404, "no eval run yet")
    return json.loads(p.read_text(encoding="utf-8"))


def _golden(state: AppState) -> dict[str, dict]:
    """eval/golden.jsonl by id (eval_dir is eval/results, so the golden set sits one level up)."""
    p = state.eval_dir.parent / "golden.jsonl"
    if not p.exists():
        return {}
    out = {}
    for line in p.read_text(encoding="utf-8").splitlines():
        if line.strip():
            it = json.loads(line)
            out[it["id"]] = {"question": it.get("question"), "reference": it.get("answer"),
                             "gold": it.get("gold", []), "tags": it.get("tags", [])}
    return out


def _join_golden(state: AppState, report: dict) -> dict:
    """Add question / reference / gold / tags to each per_question row at serve time; the file is unchanged.
    Fields already present in a row win, so a future report that carries them is never overwritten."""
    rows = report.get("per_question")
    if not isinstance(rows, list):
        return report
    golden = _golden(state)
    for row in rows:
        g = golden.get(row.get("id"))
        if g:
            for k in GOLDEN_FIELDS:
                row.setdefault(k, g[k])
    return report


@router.get("/eval/latest")
def eval_latest(_=Depends(_staff), state: AppState = Depends(get_state)):
    """latest.json, with each per_question row joined to eval/golden.jsonl by id."""
    return _join_golden(state, _serve(state, "latest.json"))


@router.get("/eval/retrieval")
def eval_retrieval(_=Depends(_staff), state: AppState = Depends(get_state)):
    return _join_golden(state, _serve(state, "latest-retrieval.json"))


@lru_cache(maxsize=1)
def _render_readme():
    spec = importlib.util.spec_from_file_location("render_readme", Path(ROOT) / "scripts" / "render_readme.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@router.get("/eval/caveats")
def eval_caveats(_=Depends(_staff), state: AppState = Depends(get_state)):
    """The README's caveat bullets, computed from latest.json by scripts/render_readme.py (leading '- ' stripped)."""
    report = _serve(state, "latest.json")
    try:
        lines = _render_readme().caveat_lines(report)
    except Exception as e:  # incomplete report or missing data/tau.json: say so instead of failing the view
        log.warning("caveats unavailable: %r", e)
        raise HTTPException(409, "caveats cannot be computed for this eval report")
    return {"caveats": [ln[2:] if ln.startswith("- ") else ln for ln in lines],
            "run_at": report.get("run_at"), "git_commit": report.get("git_commit")}


@router.get("/audit")
def audit(limit: int = Query(100, ge=1, le=1000), _=Depends(_staff), state: AppState = Depends(get_state)):
    return state.pipeline.audit.recent(limit)


@router.get("/health")
def health(state: AppState = Depends(get_state)):
    s = state.pipeline.settings
    return {"status": "ok", "index_docs": len({c.doc_id for c in state.chunks.values()}),
            "index_chunks": len(state.chunks), "device": state.device,
            "models": {"answer": s.groq_answer_model, "judge": s.groq_judge_model, "local": s.ollama_model if s.local_model_enabled else None},
            "hosted_keys": key_pool(_secret(s.groq_api_key)).status()}
