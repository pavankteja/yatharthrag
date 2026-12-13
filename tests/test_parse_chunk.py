from yatharthrag.ingest.chunk import chunk_blocks
from yatharthrag.ingest.parse import parse_html, parse_pdf
from tests.conftest import HEADER


def test_parse_pdf_tracks_page_and_para(sample_pdf):
    blocks = parse_pdf(sample_pdf, "t")
    b = next(b for b in blocks if "within thirty days" in b.text)
    assert b.page == 2 and b.para == "5.1" and b.bbox is not None


def test_sub_item_appends_to_top_para(sample_pdf):
    blocks = parse_pdf(sample_pdf, "t")
    assert next(b for b in blocks if "Special Committee" in b.text).para == "5.1(a)"
    assert next(b for b in blocks if "key fact statement" in b.text).para == "6(1)"


def test_running_header_and_page_numbers_dropped(sample_pdf):
    texts = [b.text for b in parse_pdf(sample_pdf, "t")]
    assert not any(HEADER in t for t in texts)
    assert not any(t.strip().isdigit() for t in texts)


def test_chunks_keep_provenance_and_overlap(sample_pdf):
    chunks = chunk_blocks(parse_pdf(sample_pdf, "t"), "t", "Test", "regulatory", target_tokens=40)
    assert len(chunks) >= 2
    assert chunks[0].chunk_id == "t-0000"
    assert any("5.1" in c.paras for c in chunks)
    assert all(c.page_start <= c.page_end for c in chunks)
    assert set(chunks[0].text.split()[-5:]) & set(chunks[1].text.split())  # overlap
    assert all(c.bboxes for c in chunks)


def test_parse_html_faq(tmp_path):
    p = tmp_path / "f.html"
    p.write_text(
        "<html><nav>menu</nav><script>var x=1;</script>"
        "<h3>What is EMI?</h3><p>Equated monthly instalment.</p>"
        "<h3>Who can apply?</h3><p>Any resident Indian.</p></html>",
        encoding="utf-8",
    )
    blocks = parse_html(p, "faq")
    assert [b.para for b in blocks] == ["Q1", "Q1", "Q2", "Q2"]
    joined = " ".join(b.text for b in blocks)
    assert "menu" not in joined and "var x" not in joined


def test_stray_out_of_sequence_sub_marker_keeps_para(tmp_path):
    import pymupdf

    path = tmp_path / "stray.pdf"
    doc = pymupdf.open()
    page = doc.new_page()
    y = 100
    for line in [
        "2. A bank shall keep records for five years from the date of the transaction.",
        "(1) Records shall be kept in a retrievable form for the stated period.",
        "(3) Stray quoted text from a footnote that is not part of this paragraph.",
        "(2) Records of identity shall be kept for five years after the account closes.",
    ]:
        page.insert_text((72, y), line, fontsize=10)
        y += 30
    doc.save(path)
    paras = {b.text[:3]: b.para for b in parse_pdf(path, "t")}
    assert paras["(3)"] == "2(1)"
    assert paras["(2)"] == "2(2)"


def test_label_cites_fresh_content_not_overlap(sample_pdf):
    chunks = chunk_blocks(parse_pdf(sample_pdf, "t"), "t", "Test", "regulatory", target_tokens=40)
    c = next(c for c in chunks if c.page_start == 3)
    assert c.label.startswith("[t ¶6") and c.label.endswith("p.3]")
    assert min(c.bboxes) == 3  # highlight only covers the fresh content
    # the chunk before it ends on page 2, and its overlap tail is carried into c's text
    prev = chunks[chunks.index(c) - 1]
    assert prev.page_end == 2 and set(prev.text.split()[-5:]) & set(c.text.split())


def test_parse_html_trims_sbi_page_chrome(tmp_path):
    p = tmp_path / "sbi.html"
    p.write_text(
        "<html><h2>Get a Callback</h2><p>Please wait...</p>"
        "<h2>Frequently Asked Questions (FAQs)</h2>"
        "<h4>What is Pre-EMI?</h4><p>Pay only interest.</p>"
        "<h4>What is EMI?</h4><p>Monthly instalment.</p>"
        "<p>Last Updated On : Saturday, 16-07-2022</p>"
        "<h2>Interest Rates</h2><p>7.50% p.a.</p><p>Was this helpful ?</p></html>",
        encoding="utf-8",
    )
    blocks = parse_html(p, "sbi")
    assert [b.para for b in blocks] == ["Q1", "Q1", "Q2", "Q2", "Q2"]
    joined = " ".join(b.text for b in blocks)
    assert "Callback" not in joined and "helpful" not in joined and "7.50%" not in joined


def test_parse_html_sbi_terms_clauses(tmp_path):
    # shape copied from data/raw/sbi/savings_account_terms.html (trimmed)
    p = tmp_path / "terms.html"
    p.write_text(
        '<html><div>The contents have been translated from English version using AI.</div>'
        '<h1>Savings Bank Account - Customer Care</h1>'
        '<div class="card"><div class="icon-text"><p class="card-title ">Savings Bank Account</p></div>'
        '<ul class="featureMenu"><li class="nav-item"><a><span>Savings Bank Account</span></a></li></ul></div>'
        '<div class="tab-pane  active " id="menu_0"><h3>Savings Bank Account</h3><ul>'
        '<li class="cont-text-li">Savings Bank Accounts are intended to cultivate the saving habit.</li>'
        '<li class="cont-text-li">KYC is mandatory:<ul><li>Passport</li><li>Voter ID</li></ul></li>'
        '<li class="cont-text-li">Interest is credited quarterly.</li></ul>'
        '<p>Last Updated On : Saturday, 16-07-2022</p></div>'
        '<h2>Interest Rates</h2><p>7.50%</p></html>',
        encoding="utf-8",
    )
    blocks = parse_html(p, "terms")
    texts = [b.text for b in blocks]
    assert texts[0] == "Savings Bank Account"  # content-pane title; breadcrumb/menu dupes dropped
    assert texts.count("Savings Bank Account") == 1
    assert not any("translated" in t or "7.50%" in t or "Customer Care" in t for t in texts)
    paras = [b.para for b in blocks]
    assert paras[0] is None
    assert paras[1:] == ["P1", "P2", "P2", "P2", "P3", "P3"]


def test_non_latin_blocks_dropped(tmp_path):
    import pymupdf

    from yatharthrag.ingest.parse import _is_latin, parse_pdf

    assert not _is_latin("भारतीय ǐरज़वर् बैंक Reserve")
    assert _is_latin("Reserve Bank of India 2016")
    assert _is_latin("1234")
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 100), "1. A bank shall report every fraud promptly.", fontsize=10)
    path = tmp_path / "x.pdf"
    doc.save(path)
    assert len(parse_pdf(path, "x")) == 1


def test_mixed_script_block_keeps_ascii_words():
    from yatharthrag.ingest.parse import _strip_mixed_script

    assert _strip_mixed_script("भारतीय ǐरज़वर् बैंक Reserve Bank of India").endswith("Reserve Bank of India")
    assert _strip_mixed_script("Plain English text") == "Plain English text"


def test_mixed_script_keeps_rupee_and_punctuation():
    from yatharthrag.ingest.parse import _strip_mixed_script

    out = _strip_mixed_script("The penalty shall not exceed ₹5,00,000 – as “prescribed” under Section 47A; वित्त मंत्रालय")
    assert out == "The penalty shall not exceed ₹5,00,000 – as “prescribed” under Section 47A;"
