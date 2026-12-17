"""Environment-based configuration. Copy .env.example to .env to change anything.

Secrets (LLM API keys) are read here on the server only and are never sent to the browser.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent


def _load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv(BACKEND_DIR / ".env")


def _bool(name: str, default: bool) -> bool:
    v = os.environ.get(name)
    return default if v is None else v.strip().lower() in ("1", "true", "yes", "on")


@dataclass(frozen=True)
class Settings:
    app_name: str = "ROADGUARD AI"
    version: str = "1.0.0"
    data_dir: Path = field(default_factory=lambda: Path(os.environ.get("RG_DATA_DIR", BACKEND_DIR / "data")).resolve())
    frontend_dir: Path = field(default_factory=lambda: Path(os.environ.get("RG_FRONTEND_DIR", PROJECT_DIR / "frontend")).resolve())
    host: str = os.environ.get("RG_HOST", "127.0.0.1")
    port: int = int(os.environ.get("RG_PORT", "8000"))
    max_upload_mb: int = int(os.environ.get("RG_MAX_UPLOAD_MB", "300"))
    allowed_extensions: tuple = (".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v")
    cors_origins: tuple = tuple(o.strip() for o in os.environ.get(
        "RG_CORS_ORIGINS", "http://127.0.0.1:8000,http://localhost:8000,http://localhost:5173").split(",") if o.strip())
    yolo_model: str = os.environ.get("RG_YOLO_MODEL", "yolo11n.pt")
    retention_days: int = int(os.environ.get("RG_RETENTION_DAYS", "0"))  # 0 = keep until deleted
    blur_heads_default: bool = _bool("RG_BLUR_HEADS", False)
    log_level: str = os.environ.get("RG_LOG_LEVEL", "INFO")
    # Optional LLM used ONLY to rephrase grounded assistant answers. Off unless configured.
    llm_provider: str = os.environ.get("RG_LLM_PROVIDER", "").strip().lower()  # "", "anthropic", "openai"
    llm_api_key: str = os.environ.get("RG_LLM_API_KEY", "")
    llm_model: str = os.environ.get("RG_LLM_MODEL", "")
    llm_base_url: str = os.environ.get("RG_LLM_BASE_URL", "")

    @property
    def model_path(self) -> str:
        p = Path(self.yolo_model)
        return str(p if p.is_absolute() else self.data_dir / "models" / p.name)

    @property
    def db_url(self) -> str:
        return os.environ.get("RG_DATABASE_URL", f"sqlite:///{(self.data_dir / 'roadguard.db').as_posix()}")

    @property
    def llm_enabled(self) -> bool:
        return bool(self.llm_provider and self.llm_api_key and self.llm_model)


settings = Settings()
for sub in ("videos", "sessions", "models", "tmp"):
    (settings.data_dir / sub).mkdir(parents=True, exist_ok=True)
