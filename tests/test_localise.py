import pymupdf

from yatharthrag.generate import parse_citations
from yatharthrag.index import build_index, load_index
from yatharthrag.ingest.chunk import chunk_blocks
from yatharthrag.ingest.parse import parse_pdf
from yatharthrag.render import highlight_boxes, render_page_png
from yatharthrag.retrieve import Hit
from yatharthrag.types import Chunk, Span


def _synthetic() -> Chunk:
    t47 = "47. The Central Fraud Registry shall be maintained by the Reserve Bank as a searchable database."
    t49 = "49. Banks shall report the fraud to the Reserve Bank within 14 days of classification."
    text = t47 + " " + t49
    spans = [Span(para="47", page=18, bbox=(0, 0, 10, 10), start=0, end=len(t47)),
             Span(para="49", page=18, bbox=(0, 20, 10, 30), start=len(t47) + 1, end=len(text))]
    return Chunk(chunk_id="fraud-0001", doc_id="fraud", title="Fraud", collection="regulatory", text=text,
                 page_start=18, page_end=18, paras=["47", "49"], bboxes={18: [(0, 0, 10, 10), (0, 20, 10, 30)]},
                 spans=spans)


def _hit(chunk):
    return Hit(chunk, 1, 1, 0.03, 0.9)


def test_span_offsets_match_text(sample_pdf):
    blocks = parse_pdf(sample_pdf, "sample")
    chunks = chunk_blocks(blocks, "sample", "S", "regulatory", target_tokens=40)
    texts = {b.text for b in blocks}
    assert any(len(c.spans) > 1 for c in chunks)
    for c in chunks:
        assert c.spans
        for s in c.spans:
            assert c.text[s.start:s.end] in texts
    assert {s.para for c in chunks for s in c.spans if s.para} >= {c.paras[0] for c in chunks if c.paras}


def test_spans_persist_through_index(tmp_path, sample_chunks):
    build_index(sample_chunks, tmp_path / "idx")
    idx = load_index(tmp_path / "idx")
    for c in sample_chunks:
        assert idx.chunks[c.chunk_id].spans == c.spans


def test_claim_localises_to_supporting_paragraph():
    text, cites = parse_citations("Banks must report within 14 days [S1].", [_hit(_synthetic())])
    assert "[fraud ¶49 p.18]" in text and "¶47" not in text
    c = cites[0]
    assert (c.para, c.page, c.bboxes) == ("49", 18, [(0, 20, 10, 30)]) and "14 days" in c.quote


def test_paragraph_across_page_break_cites_supporting_page():
    a = "65. (2) The bank shall capture the KYC records of the customer as per the template."
    b = "Records shall be uploaded onto CKYCR within 10 days of commencement of the relationship."
    text = a + " " + b
    spans = [Span(para="65(2)", page=60, bbox=(0, 700, 10, 710), start=0, end=len(a)),
             Span(para="65(2)", page=61, bbox=(0, 50, 10, 60), start=len(a) + 1, end=len(text))]
    ch = Chunk(chunk_id="kyc-0100", doc_id="kyc", title="KYC", collection="regulatory", text=text,
               page_start=60, page_end=61, paras=["65(2)"], bboxes={60: [(0, 700, 10, 710)], 61: [(0, 50, 10, 60)]},
               spans=spans)
    out, cites = parse_citations("Upload to CKYCR within 10 days [S1].", [_hit(ch)])
    c = cites[0]
    assert (c.para, c.page, c.bboxes) == ("65(2)", 61, [(0, 50, 10, 60)]) and "10 days" in c.quote
    assert "[kyc ¶65(2) p.61]" in out
    _, cites = parse_citations("The bank shall capture KYC records as per the template [S1].", [_hit(ch)])
    assert cites[0].page == 60


def test_one_source_two_claims_two_citations_deduped():
    ans = ("The Central Fraud Registry is a searchable database [S1]. Report within 14 days [S1]. "
           "Also report within 14 days of classification [S1].")
    text, cites = parse_citations(ans, [_hit(_synthetic())])
    assert [c.para for c in cites] == ["47", "49"]
    assert text.count("¶47") == 1 and text.count("¶49") == 2


def test_no_overlap_falls_back_to_first_fresh_para():
    _, cites = parse_citations("Zebra quantum [S1].", [_hit(_synthetic())])
    assert cites[0].para == "47"


def test_chunk_without_spans_keeps_old_label():
    c = _synthetic().model_copy(update={"spans": []})
    text, cites = parse_citations("x [S1]", [_hit(c)])
    assert "[fraud ¶47 p.18]" in text and cites[0].para == "47"


def _changed(a: bytes, b: bytes) -> int:
    pa, pb = pymupdf.Pixmap(a), pymupdf.Pixmap(b)
    return sum(1 for x, y in zip(pa.samples, pb.samples) if x != y)


def test_render_with_para_highlights_less(sample_pdf):
    chunks = chunk_blocks(parse_pdf(sample_pdf, "sample"), "sample", "S", "regulatory", target_tokens=500)
    ch = next(c for c in chunks if 2 in c.bboxes and len({s.para for s in c.spans if s.page == 2}) > 1)
    plain = render_page_png(str(sample_pdf), 2, ())
    whole = render_page_png(str(sample_pdf), 2, highlight_boxes(ch, 2))
    one = render_page_png(str(sample_pdf), 2, highlight_boxes(ch, 2, next(s.para for s in ch.spans if s.page == 2 and s.para)))
    assert 0 < _changed(plain, one) < _changed(plain, whole)
