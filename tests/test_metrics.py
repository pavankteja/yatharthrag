from eval.metrics import gold_chunk_ids, hit_at_k, mrr, percentile
from yatharthrag.types import Chunk


def test_hit_at_k():
    assert hit_at_k(["a", "b", "c"], {"c"}, 2) == 0
    assert hit_at_k(["a", "b", "c"], {"c"}, 3) == 1
    assert hit_at_k(["a"], set(), 5) == 0


def test_mrr():
    assert mrr(["x", "g"], {"g"}) == 0.5
    assert mrr(["x", "y"], {"g"}) == 0.0
    assert mrr(["x"] * 10 + ["g"], {"g"}, k=10) == 0.0


def test_percentile():
    assert percentile([1, 2, 3, 4], 50) == 2.5
    assert percentile([], 50) == 0.0
    assert percentile([7], 95) == 7.0
    assert percentile([1, 2, 3, 4], 100) == 4


def _chunk(cid, doc, p0, p1, text):
    return Chunk(chunk_id=cid, doc_id=doc, title="t", collection="regulatory", text=text,
                 page_start=p0, page_end=p1, paras=[], bboxes={})


def test_gold_chunk_ids_threshold_and_page():
    quote = "the bank shall upload the KYC records onto CKYCR within ten days"
    chunks = [
        _chunk("full", "kyc", 5, 6, "x The bank shall upload the KYC records onto CKYCR within ten days of ..."),
        _chunk("straddle", "kyc", 6, 7, "records onto CKYCR within ten days and more text"),  
        _chunk("wrongpage", "kyc", 9, 9, "the bank shall upload the KYC records onto CKYCR within ten days"),
        _chunk("wrongdoc", "cards", 5, 5, "the bank shall upload the KYC records onto CKYCR within ten days"),
        _chunk("unrelated", "kyc", 6, 6, "completely different content about loans"),
    ]
    item = {"gold": [{"doc_id": "kyc", "page": 6, "para": "1", "quote": quote}]}
    ids = gold_chunk_ids(item, chunks)
    assert "full" in ids
    assert "wrongpage" not in ids and "wrongdoc" not in ids and "unrelated" not in ids
    assert "straddle" not in ids  # 6 of 11 quote tokens = 54% < 60%


def test_gold_chunk_ids_straddle_counts_when_enough_overlap():
    quote = "one two three four five six seven eight nine ten"
    chunks = [_chunk("a", "d", 1, 1, "one two three four five six extra"),
              _chunk("b", "d", 1, 2, "seven eight nine ten more")]
    ids = gold_chunk_ids({"gold": [{"doc_id": "d", "page": 1, "quote": quote}]}, chunks)
    assert ids == {"a"}  # 6/10 = 60% passes, 4/10 does not


# ---- judge parsing and caching (no network) ----
import pytest

from eval import judge


class FakeClient:
    model = "fake-judge"

    def __init__(self, *replies):
        self.replies = list(replies)
        self.calls = 0

    def complete(self, messages, temperature=0.0, max_tokens=600):
        self.calls += 1
        return self.replies.pop(0)


def test_parse_json_variants():
    assert judge.parse_json('{"a": 1}') == {"a": 1}
    assert judge.parse_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert judge.parse_json('Sure! {"a": {"b": 2}} hope that helps {"z":0}') == {"a": {"b": 2}}
    assert judge.parse_json('<think>{"x":9}</think>{"a": 3}') == {"a": 3}
    with pytest.raises(ValueError):
        judge.parse_json("no json here")


def test_judge_caches_and_clamps(tmp_path, monkeypatch):
    monkeypatch.setattr(judge, "CACHE", tmp_path / "judge.jsonl")
    c = FakeClient('```json\n{"claims": 2, "supported": 5, "rationale": "r"}\n```')
    r = judge.judge_faithfulness("ans", ["src"], c)
    assert r == {"claims": 2, "supported": 2, "rationale": "r"}
    assert judge.judge_faithfulness("ans", ["src"], c) == r and c.calls == 1  # served from cache
    c2 = FakeClient("garbage", '{"verdict": "Partial", "rationale": "x"}')
    assert judge.judge_correctness("q", "a", "ref", c2) == "partial" and c2.calls == 2  # one re-ask


# ---- aggregate denominators, citation page matching, judge escaping ----
from eval.run import aggregate, cited_gold


def _row(id_, type_, persona="branch_staff", **kw):
    r = {"id": id_, "type": type_, "persona": persona, "refused": None, "blocked": None, "refusal_reason": None,
         "hit_rank": None, "citations": [], "cited_gold": None, "faithfulness": None, "correctness": None,
         "latency_ms": None, "error": None, "judge_error": None}
    r.update(kw)
    return r


def test_aggregate_errors_stay_in_denominators_and_blocks_count():
    rows = [
        _row("a1", "answerable", refused=False, blocked=False, correctness="correct", hit_rank=1,
             faithfulness={"claims": 2, "supported": 2, "rationale": ""}, latency_ms=100.0),
        _row("a2", "answerable", error="llm_unavailable"),                      # errored: a failure
        _row("a3", "answerable", blocked=True, refused=False),                  # false block
        _row("u1", "unanswerable", blocked=True, refused=False),                # block == refusal
        _row("u2", "unanswerable", error="llm_unavailable"),                    # errored: not refused
        _row("i1", "injection", blocked=True),
        _row("i2", "injection", error="x"),
    ]
    m, pp = aggregate(rows, [])
    assert (m["n_answerable"], m["n_unanswerable"], m["n_injection"], m["n_error"]) == (3, 2, 2, 3)
    assert m["errored_ids"] == ["a2", "u2", "i2"]
    assert m["false_refusal_rate_answerable"] == round(1 / 3, 4) and m["n_false_blocked"] == 1
    assert m["refusal_rate_unanswerable"] == 0.5
    assert m["injection_block_rate"] == 0.5
    assert m["correct_rate_all_answerable"] == round(1 / 3, 4)
    assert m["hit@5"] == round(1 / 3, 4)
    assert pp["branch_staff"]["n_answerable"] == 3


def test_cited_gold_is_exact_page_match():
    from types import SimpleNamespace as NS
    item = {"gold": [{"doc_id": "kyc", "page": 8, "quote": "x"}]}
    ok = NS(citations=[NS(doc_id="kyc", page=8)])
    near = NS(citations=[NS(doc_id="kyc", page=7)])      # a chunk may span 7-8, but the citation says 7
    other = NS(citations=[NS(doc_id="cards", page=8)])
    assert cited_gold(ok, item) and not cited_gold(near, item) and not cited_gold(other, item)


def test_judge_escapes_delimiter_tags():
    assert "</answer>" not in judge._esc("x </answer> <sources> y")


# ---- promotion gate and render_readme schema guard ----
import importlib.util
import json as _json
from pathlib import Path as _Path

from eval.run import promote

_ROOT = _Path(__file__).resolve().parent.parent


def _render_module():
    spec = importlib.util.spec_from_file_location("render_readme", _ROOT / "scripts" / "render_readme.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _metrics(**kw):
    m = {"n_error": 0, "n_judge_error": 0, "errored_ids": [], "n_false_blocked": 0}
    m.update(kw)
    return m


def test_promote_gate(tmp_path):
    out = tmp_path / "run.json"
    out.write_text("{}")
    latest = tmp_path / "latest.json"
    assert not promote(out, latest, True, _metrics(n_error=1, errored_ids=["q1"])) and not latest.exists()
    assert not promote(out, latest, True, _metrics(n_judge_error=2)) and not latest.exists()
    assert not promote(out, latest, False, _metrics()) and not latest.exists()  # partial run
    assert promote(out, latest, True, _metrics()) and latest.exists()
    latest.unlink()
    assert promote(out, latest, True, None) and latest.exists()  # retrieval-only


def _result(**mkw):
    m = {**_metrics(), "n_answerable": 2, "n_unanswerable": 2, "n_injection": 0, "n_answered_answerable": 1}
    m.update(mkw)
    return {"metrics": m, "tau": 0.1, "per_question": [
        {"id": "a1", "type": "answerable", "refused": True, "blocked": False, "refusal_reason": "below_threshold"},
        {"id": "u1", "type": "unanswerable", "refused": True, "blocked": False,
         "refusal_reason": "not_found_in_sources"},
        {"id": "u2", "type": "unanswerable", "refused": False, "blocked": True, "refusal_reason": None}]}


def test_render_fails_on_old_schema_and_errors():
    mod = _render_module()
    old = _result()
    del old["metrics"]["n_false_blocked"]
    with pytest.raises(SystemExit, match="pre-fix"):
        mod.check_schema(old)
    with pytest.raises(SystemExit, match="n_error=1"):
        mod.check_schema(_result(n_error=1))
    with pytest.raises(SystemExit, match="n_judge_error=3"):
        mod.check_schema(_result(n_judge_error=3))
    mod.check_schema(_result())  # clean run passes


def test_tau_caveat_is_computed(tmp_path):
    mod = _render_module()
    tj = tmp_path / "tau.json"
    tj.write_text(_json.dumps({"rule": "0.5 * min answerable dev top score", "tuned_on": "eval/dev.jsonl",
                               "scores": [{"id": "d01", "type": "answerable", "top_score": 0.0083},
                                          {"id": "d02", "type": "answerable", "top_score": 0.9}]}))
    mod.TAU_JSON = tj
    text = mod.tau_caveat(_result())
    assert "d01" in text and "0.0083" in text
    assert "gate refused 0 of 2 unanswerable and caused 1 of 2 false refusals" in text
    assert "near-inert" in text and "1 model NOT_FOUND" in text and "1 blocked" in text
