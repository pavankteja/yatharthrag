import json
from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")

    data_dir: Path = ROOT / "data"
    index_dir: Path = ROOT / "index"
    log_dir: Path = ROOT / "logs"

    device: str = "auto"  # auto -> cuda if available else cpu; env var DEVICE=cpu overrides
    embed_model: str = "BAAI/bge-small-en-v1.5"
    rerank_model: str = "BAAI/bge-reranker-base"
    query_prefix: str = "Represent this sentence for searching relevant passages: "

    groq_api_key: SecretStr | None = None
    groq_base_url: str = "https://api.groq.com/openai/v1"
    groq_answer_model: str = "qwen/qwen3.8-27b"
    groq_judge_model: str = "openai/gpt-oss-120b"
    groq_fallback_models: str = ""

    ollama_host: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5:3b"
    local_model_enabled: bool = True

    jwt_secret: str = "change-me"
    jwt_expiry_hours: int = 8
    rate_limit: str = "30/minute"
    max_question_chars: int = 1000
    cors_origins: str = "http://localhost:5173,http://localhost:8080"

    @property
    def tau(self) -> float:
        """Refusal threshold calibrated by the eval run; 0.0 until data/tau.json exists."""
        path = self.data_dir / "tau.json"
        if not path.exists():
            return 0.0
        return float(json.loads(path.read_text(encoding="utf-8"))["tau"])


def resolve_device() -> str:
    d = get_settings().device
    if d != "auto":
        return d
    import torch

    return "cuda" if torch.cuda.is_available() else "cpu"


@lru_cache
def get_settings() -> Settings:
    return Settings()
