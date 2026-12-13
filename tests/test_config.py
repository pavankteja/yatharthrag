from yatharthrag.config import Settings


def test_groq_key_is_secret_and_models_updated():
    s = Settings(groq_api_key="gsk_supersecret")
    assert "gsk_supersecret" not in repr(s) and "gsk_supersecret" not in str(s)
    assert s.groq_api_key.get_secret_value() == "gsk_supersecret"
    assert s.groq_answer_model == "qwen/qwen3.8-27b" and s.groq_judge_model == "openai/gpt-oss-120b"
