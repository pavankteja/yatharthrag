from yatharthrag.index import build_index, embed_query, load_index, tokenize


def test_tokenize():
    assert tokenize("CKYCR: 38 days, Rs.5") == ["ckycr", "38", "days", "rs", "5"]


def test_build_and_load_roundtrip(tmp_path, sample_chunks):
    assert len(sample_chunks) >= 2
    build_index(sample_chunks, tmp_path / "idx")
    idx = load_index(tmp_path / "idx")
    assert len(idx.chunks) == len(sample_chunks)
    assert idx.chroma.count() == len(sample_chunks)
    scores = idx.bm25.get_scores(tokenize("thirty days"))
    best = idx.bm25_ids[int(scores.argmax())]
    assert "thirty days" in idx.chunks[best].text


def test_rebuild_is_idempotent(tmp_path, sample_chunks):
    build_index(sample_chunks, tmp_path / "idx")
    build_index(sample_chunks, tmp_path / "idx")
    assert load_index(tmp_path / "idx").chroma.count() == len(sample_chunks)


def test_dense_query_finds_chunk(tmp_path, sample_chunks):
    build_index(sample_chunks, tmp_path / "idx")
    idx = load_index(tmp_path / "idx")
    res = idx.chroma.query(query_embeddings=[embed_query("deadline to file fraud report")], n_results=1)
    assert "thirty days" in res["documents"][0][0]
