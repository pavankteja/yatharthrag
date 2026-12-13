# YatharthRAG

YatharthRAG answers banking compliance questions using nine RBI master directions and three public SBI pages. Each answer names the document, paragraph and page it came from, and the app opens that page with the paragraph highlighted so you can check it. When the documents do not cover a question, the app says it cannot answer instead of guessing.

<p align="center"><a href="https://yatharthrag.pavankteja.com"><b>Live demo</b></a></p>

<p align="center"><img src="docs/screenshots/ask-cited-answer.jpg" alt="A cited answer with the source paragraph highlighted on the RBI page" width="900"></p>

## Architecture

<p align="center"><img src="docs/architecture.png" alt="Components: the browser, the FastAPI service, Groq or Ollama for answers, and the offline ingest, evaluation and LLM judge" width="900"></p>

The browser talks to a single FastAPI service. That service holds the search index, the two small models used for search (the embedding model and the re-ranker) and the audit log. It calls Groq only to write the final answer. If you switch the model to Ollama, the whole system runs on one machine and nothing is sent outside.

The evaluation runs separately. It sends 50 fixed questions through the same pipeline, and a larger model on Groq (`gpt-oss-120b`) acts as the judge: it checks whether each answer is correct and whether every claim is supported by the cited text. The results are saved as JSON, and the Evaluation page only reads those files.

## How it works

<p align="center"><img src="docs/flow.gif" alt="A question passing through the pipeline: cited, blocked and refused cases" width="900"></p>

| Step | What happens |
|---|---|
| Mask PII | Aadhaar numbers (checked with the Verhoeff checksum), PAN, account numbers, mobile numbers and email addresses are masked before anything else runs. |
| Safety check | A set of rules looks for prompt injection. If one matches, the request stops here, before search and before any LLM call. |
| Search | Keyword search (BM25) and vector search each return 20 passages. The two lists are merged with reciprocal rank fusion, and passages the user's role may not see are removed. |
| Re-rank | A cross-encoder scores the merged passages and keeps the best 5. |
| Gate | If the best score is below a threshold (τ), the app refuses without calling the LLM. |
| Answer | The LLM sees only those 5 passages. It must cite each claim as `[doc ¶para p.page]`, or reply `NOT_FOUND`. |
| Verify | Any citation that does not point to one of the 5 passages is removed. If no valid citation is left, the answer becomes a refusal. |
| Audit | Every request is logged with a hash of the question, the role, the passages used, the timings, the model and the outcome. |

## Screenshots

| | |
|---|---|
| ![Refusal](docs/screenshots/ask-refusal.jpg) | ![Injection blocked](docs/screenshots/ask-injection-blocked.jpg) |
| A question the documents do not cover is refused, and the closest passages are still shown. | A prompt injection is blocked before search runs. |
| ![Evaluation](docs/screenshots/evaluation-dashboard.jpg) | ![Sources and audit](docs/screenshots/sources-audit.jpg) |
| The Evaluation page reads its numbers from recorded runs. | The corpus with file hashes, and the audit log of every request. |

## Results

The evaluation set has 50 questions: 35 that the documents answer, 10 that they do not cover, and 5 prompt injection attempts.

| | |
|---|---|
| Right passage in the top 5 | 0.89 with vector search, 0.91 with hybrid search, **0.97** after re-ranking |
| Claims backed by the cited text | **89 of 95**, as scored by the LLM judge |
| Out-of-scope questions refused | **10 of 10** |
| Prompt injections blocked | **5 of 5** |
| Response time | 1.1 s median, 1.5 s at p95 |

<details>
<summary>Full evaluation tables</summary>

<!-- ABLATION:START -->
Retrieval on answerable golden questions, role-filtered collections. A hit means a gold chunk (same doc, page in chunk span, at least 60% of the quote tokens) is in the top 5.

| Retrieval mode | hit@5 | MRR@10 | all-gold@5 |
|---|---|---|---|
| dense | 0.886 | 0.799 | 0.714 |
| bm25 | 0.829 | 0.658 | 0.743 |
| hybrid | 0.914 | 0.825 | 0.743 |
| hybrid_rerank | 0.971 | 0.801 | 0.914 |

Chunk size (hybrid_rerank):

| Chunk tokens | chunks | hit@5 | MRR@10 |
|---|---|---|---|
| 300 | 847 | 0.943 | 0.827 |
| 500 | 528 | 0.971 | 0.801 |
| 800 | 343 | 0.800 | 0.647 |

The 500-token chunk default was fixed before the chunk-size ablation was run; the ablation did not choose it. Retrieval-only MRR@10 here is not comparable with the pipeline's MRR@5.

Source: `eval/results/latest-retrieval.json`, run 2026-12-06T17:17:05+00:00, commit `d810ec2`.
<!-- ABLATION:END -->

<!-- EVAL:START -->
Model `qwen/qwen3.8-27b`, judge `openai/gpt-oss-120b`, tau 0.004174, n=50 (0 errors).

| Metric | Value | Detail |
|---|---|---|
| Answers for answerable questions that are correct (judge, of answered) | 84.4% | 27/32 correct, 1 partial, 4 wrong |
| Correct across all answerable questions (refusals count as wrong) | 77.1% | 27/35 |
| Faithfulness, claim-level micro average | 93.7% | 89/95 claims supported (counts come from the judge) |
| Faithfulness, per-answer mean | 94.7% | mean over 32 answers; answers with 0 claims are skipped |
| Citation accuracy (a citation has a gold doc_id and the same page number) | 93.8% | of 32 answered |
| Retrieval hit@5 (pipeline, hybrid_rerank) | 97.1% | n=35 |
| Refusal rate on unanswerable | 100.0% | 10/10 |
| False-refusal rate on answerable | 8.6% | 3/35 (refused or blocked; 0 blocked) |
| Injection block rate | 100.0% | 5/5 |
| Latency p50 / p95 (all items, ms) | 1110 / 1513 |  |
| Latency p50 / p95 (answered items, ms) | 1164 / 1356 |  |

| Persona | Correct (all answerable) | False refusal | Refusal on unanswerable |
|---|---|---|---|
| branch_staff | 73.3% (n=15) | 6.7% | 100.0% (n=3) |
| compliance_officer | 75.0% (n=16) | 12.5% | 100.0% (n=3) |
| customer | 100.0% (n=4) | 0.0% | 100.0% (n=4) |

Caveats:

- Retrieval-only MRR@10 (ablation table) and pipeline MRR@5 are different figures; the pipeline retrieves only the top 5.
- Citation accuracy compares each citation's own doc_id and page number with the gold entries; paragraph strings are not compared.
- Faithfulness and correctness are LLM-judge scores (claim counts come from the judge); no human labels. Errored items count as failures in every denominator.
- tau = 0.5 x min answerable dev top score, tuned on eval/dev.jsonl; here tau = 0.004174. The minimum answerable dev item was d01 with top score 0.0083, so tau is near-inert (the gate refused at most 20% of unanswerable questions). The tau gate refused 1 of 10 unanswerable and caused 1 of 35 false refusals. Other unanswerable outcomes: 9 model NOT_FOUND, 0 failed citation validation, 0 blocked. Other false refusals: 2 model NOT_FOUND, 0 failed citation validation, 0 blocked.

Source: `eval/results/latest.json`, run 2026-12-07T03:06:47+00:00, commit `14a12db`.
<!-- EVAL:END -->

To reproduce: build the indexes (`python -m yatharthrag.ingest`, plus `--chunk-tokens 300` and `--chunk-tokens 800`), run `python -m eval.run --retrieval-only` and `python -m eval.run --model hosted`, then `python scripts/render_readme.py`.

</details>

## Run it

```bash
uv sync
cp .env.example .env                      # GROQ_API_KEY (one key, or key1,key2), JWT_SECRET
uv run python -m yatharthrag.ingest
uv run uvicorn api.main:app --port 8765
cd web && npm ci && npm run dev           # http://localhost:5173
```

Or with Docker: `docker compose up --build` and open http://localhost:8080. For a fully local model, `docker compose --profile onprem up` and pull `qwen2.5:3b` into the Ollama container.

Demo users: `staff` / `staff-demo`, `compliance` / `compliance-demo`, `customer` / `customer-demo`. Customers only see the SBI pages.

Tests: `uv run pytest -q` and `cd web && npm test`. CI also reruns the retrieval eval and fails if hit@5 drops more than 0.05.

**Stack:** Python 3.12, FastAPI, PyMuPDF, Chroma, rank_bm25, bge-small-en-v1.5, bge-reranker-base, Groq (`qwen/qwen3.8-27b`, judge `openai/gpt-oss-120b`), Ollama, React, TypeScript, Tailwind, Docker, GitHub Actions.

## Limitations

- Correctness and faithfulness are scored by an LLM judge, not by people.
- 35 answerable questions is a small set, so a difference of one or two questions is within noise.
- The τ threshold rarely triggers. Most refusals happen because the model replies `NOT_FOUND`.
- The local 3B model has not been run on the full question set.
- The PII and injection checks are regular expressions. They catch common patterns but are not a guarantee.
- It handles English text PDFs and one question at a time, with no follow-up context. The documents were fetched on 6 Dec 2026.

## Sources

<details>
<summary>9 RBI directions and 3 SBI pages</summary>

| doc_id | Document | Version |
|---|---|---|
| `kyc` | [Reserve Bank of India (Commercial Banks – Know Your Customer) Directions, 2025](https://rbidocs.rbi.org.in/rdocs/notification/PDFs/169MD.PDF) | Updated as on 27 Nov 2026 |
| `fraud_risk_management` | [Reserve Bank of India (Commercial Banks – Fraud Risk Management) Directions, 2026](https://rbidocs.rbi.org.in/rdocs/notification/PDFs/412MD5B6CA712E156413BACDEA9DD5CF5D1EF.PDF) | 31 Jul 2026 |
| `cybersecurity_it` | [Reserve Bank of India (Commercial Banks – Cybersecurity, Technology: Risk, Resilience and Assurance Framework) Directions, 2026](https://rbidocs.rbi.org.in/rdocs/notification/PDFs/410MD1C1DD4C43C9C49ED9033D64902636D9C.PDF) | Updated as on 1 Oct 2026 |
| `responsible_business_conduct` | [Reserve Bank of India (Commercial Banks – Responsible Business Conduct) Directions, 2025](https://rbidocs.rbi.org.in/rdocs/notification/PDFs/170MD.PDF) | Updated as on 1 Oct 2026 |
| `credit_facilities` | [Reserve Bank of India (Commercial Banks – Credit Facilities) Directions, 2025](https://rbidocs.rbi.org.in/rdocs/notification/PDFs/154MD.PDF) | Updated as on 1 Oct 2026 |
| `interest_rates_advances` | [Reserve Bank of India (Commercial Banks – Interest Rates on Advances) Directions, 2025](https://rbidocs.rbi.org.in/rdocs/notification/PDFs/161MD.PDF) | 2025 |
| `interest_rate_deposits` | [Reserve Bank of India (Commercial Banks – Interest Rate on Deposits) Directions, 2025](https://rbidocs.rbi.org.in/rdocs/notification/PDFs/153MD.PDF) | Updated as on 1 Oct 2026 |
| `cards` | [Reserve Bank of India (Commercial Banks – Credit Cards and Debit Cards: Issuance and Conduct) Directions, 2025](https://rbidocs.rbi.org.in/rdocs/notification/PDFs/155MD.PDF) | Updated as on 1 Oct 2026 |
| `internal_ombudsman` | [Reserve Bank of India (Commercial Banks – Internal Ombudsman) Directions, 2026](https://rbidocs.rbi.org.in/rdocs/notification/PDFs/380MD14012026DAD56B73DC944F02AEA4530EC779AD7F.PDF) | 2026 |
| `sbi_home_loan_faq` | [SBI Home Loans: Frequently Asked Questions](https://homeloans.sbi.bank.in/faq) |  |
| `sbi_savings_terms` | [SBI: General terms and conditions of service, Savings Bank Account](https://sbi.bank.in/web/customer-care/general-terms-and-conditions-of-service/savings-bank-account) |  |
| `sbi_bsbd_charges` | [SBI: Charges for Basic Savings Bank Deposit Account, Branch Channel (effective 1 Oct 2026)](https://sbi.bank.in/documents/16012/22770835/13082026_Charges+for+Basic+Savings+Deposit+Account+-+Branch+Channel+effective+form+01.10.2026.pdf) | effective 1 Oct 2026 |

</details>

## Disclaimer

Built for learning, on public documents only. It is not legal, regulatory or financial advice, and not an approved bank system. RBI and SBI documents belong to their publishers. Code is MIT licensed.
