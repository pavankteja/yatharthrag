from pathlib import Path

import pymupdf
import pytest

HEADER = "RESERVE BANK OF INDIA - TEST"


@pytest.fixture(scope="session")
def sample_pdf(tmp_path_factory) -> Path:
    """3-page PDF: running header + page number on every page, paras 5/5.1 on p2, 6 on p3."""
    path = tmp_path_factory.mktemp("pdf") / "sample.pdf"
    doc = pymupdf.open()
    pages = [
        ["Chapter I - Preliminary",
         "1. These Directions apply to all commercial banks in the test universe.",
         "2. Definitions follow the Act unless the context requires otherwise here."],
        ["5. A bank shall report every fraud to the Reserve Bank promptly and fully.",
         "5.1 The report shall be filed within thirty days of the fraud being classified.",
         "(a) The Special Committee of the Board shall review the report every quarter."],
        ["6. Penal charges shall not be capitalised or added to the rate of interest.",
         "(1) Penal charges shall be reasonable and disclosed in the key fact statement."],
    ]
    for i, lines in enumerate(pages, start=1):
        page = doc.new_page()
        page.insert_text((72, 40), HEADER, fontsize=9)
        y = 100
        for line in lines:
            page.insert_text((72, y), line, fontsize=10)
            y += 30
        page.insert_text((300, 800), str(i), fontsize=9)
    doc.save(path)
    return path


@pytest.fixture(scope="session")
def sample_chunks(sample_pdf):
    from yatharthrag.ingest.chunk import chunk_blocks
    from yatharthrag.ingest.parse import parse_pdf

    blocks = parse_pdf(sample_pdf, "sample")
    return chunk_blocks(blocks, "sample", "Sample Directions", "regulatory", target_tokens=40)


@pytest.fixture(scope="session")
def small_index(sample_chunks, tmp_path_factory):
    """Regulatory sample chunks plus synthetic public (customer-facing) KYC chunks."""
    from yatharthrag.index import build_index, load_index
    from yatharthrag.types import Chunk

    def pub(i: int, text: str) -> Chunk:
        return Chunk(chunk_id=f"sbi_kyc#{i}", doc_id="sbi_kyc", title="SBI KYC", collection="public",
                     text=text, page_start=1, page_end=1, paras=[str(i)], bboxes={})

    public = [
        pub(1, "To open a savings account you need proof of identity and proof of address, such as Aadhaar or passport."),
        pub(2, "Customers can submit KYC documents at any branch; a recent photograph is also required."),
        pub(3, "Savings accounts earn interest quarterly and a minimum balance may apply."),
    ]
    reg_kyc = Chunk(chunk_id="kyc_md#1", doc_id="kyc_md", title="KYC Master Direction", collection="regulatory",
                    text="Regulated entities shall verify KYC documents, officially valid documents and customer due diligence KYC documents.",
                    page_start=1, page_end=1, paras=["1"], bboxes={})
    d = tmp_path_factory.mktemp("idx") / "index"
    build_index(list(sample_chunks) + public + [reg_kyc], d)
    return load_index(d)
