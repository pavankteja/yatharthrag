import pytest

from yatharthrag.config import get_settings
from yatharthrag.retrieve import ROLE_COLLECTIONS, Retriever, rrf

RERANKER = get_settings().rerank_model
MODES = ["dense", "bm25", "hybrid", "hybrid_rerank"]


def test_rrf_orders_by_fused_rank():
    out = [i for i, _ in rrf([["a", "b"], ["a", "c"]])]
    assert out[0] == "a" and set(out) == {"a", "b", "c"}
    assert dict(rrf([["a"], ["a"]]))["a"] == pytest.approx(2 / 61)


def test_role_mapping():
    assert ROLE_COLLECTIONS["customer"] == {"public"}
    assert ROLE_COLLECTIONS["staff"] == {"regulatory", "public"}


@pytest.mark.parametrize("mode", MODES)
def test_customer_never_sees_regulatory(small_index, mode):
    hits, _ = Retriever(small_index, RERANKER).search("KYC documents", mode, {"public"}, k=5)
    assert hits and all(h.chunk.collection == "public" for h in hits)


def test_staff_can_see_regulatory(small_index):
    hits, _ = Retriever(small_index, RERANKER).search("KYC documents verify due diligence", "hybrid", {"regulatory", "public"}, k=5)
    assert any(h.chunk.collection == "regulatory" for h in hits)


def test_modes_and_trace(small_index):
    r = Retriever(small_index, RERANKER)
    q = "report fraud within thirty days"
    allowed = {"regulatory", "public"}
    for mode in MODES:
        hits, trace = r.search(q, mode, allowed, k=3)
        assert 0 < len(hits) <= 3
        assert {"bm25", "dense", "fused", "ms"} <= trace.keys()
    hits, _ = r.search(q, "hybrid_rerank", allowed, k=3)
    assert all(h.rerank_score is not None and 0 <= h.rerank_score <= 1 for h in hits)
    assert hits[0].chunk.doc_id == "sample"
    d, _ = r.search(q, "dense", allowed, k=3)
    assert all(h.rrf == 0.0 and h.rerank_score is None for h in d)


def test_rerank_score_is_a_single_sigmoid():
    from yatharthrag.retrieve import _cross_encoder, rerank_scores

    try:
        model = _cross_encoder(RERANKER)
    except Exception as e:  # model not cached / unavailable
        pytest.skip(f"reranker unavailable: {e}")
    kyc = "The bank shall obtain a self-attested photograph and a copy of the officially valid document for KYC."
    irrelevant, relevant = rerank_scores(model, [
        ("What is the recipe for butter chicken?", kyc),
        ("What documents are needed for KYC of a customer?", kyc),
    ])
    assert irrelevant < 0.1
    assert relevant > 0.5
