"""Shared app state, auth dependencies and the rate limiter."""
from dataclasses import dataclass, field
from pathlib import Path

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from slowapi import Limiter
from slowapi.util import get_remote_address

from api.auth import decode_token
from yatharthrag.config import ROOT, get_settings
from yatharthrag.pipeline import PipelineDeps
from yatharthrag.retrieve import ROLE_COLLECTIONS


@dataclass
class AppState:
    pipeline: PipelineDeps
    chunks: dict                      # chunk_id -> Chunk
    sources: list[dict]               # data/sources.json rows
    chunk_counts: dict[str, int]      # doc_id -> chunks (from index/manifest.json)
    users: dict[str, dict]            # username -> {role, salt, hash, iterations}
    root: Path = ROOT                 # source "path" values are relative to this
    eval_dir: Path = ROOT / "eval" / "results"
    device: str = "cpu"
    extra: dict = field(default_factory=dict)


@dataclass
class User:
    sub: str
    role: str


def get_state(request: Request) -> AppState:
    return request.app.state.rc


def _bearer_user(request: Request) -> User | None:
    header = request.headers.get("authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return None
    try:
        claims = decode_token(request.app.state.rc.pipeline.settings.jwt_secret, token)
    except (jwt.PyJWTError, AttributeError):
        return None
    return User(str(claims["sub"]), str(claims["role"]))


def rate_key(request: Request) -> str:
    """Rate-limit per user (JWT sub); fall back to the client IP for unauthenticated calls."""
    user = _bearer_user(request)
    return f"user:{user.sub}" if user else get_remote_address(request)


limiter = Limiter(key_func=rate_key)


def rate_limit_value() -> str:
    return get_settings().rate_limit


_bearer = HTTPBearer(auto_error=False)


def current_user(request: Request, creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> User:
    unauth = HTTPException(401, "missing or invalid token", headers={"WWW-Authenticate": "Bearer"})
    if creds is None:
        raise unauth
    user = _bearer_user(request)
    if user is None:
        raise unauth
    if user.role not in ROLE_COLLECTIONS:
        raise HTTPException(403, "unknown role")
    return user


def require_roles(*roles: str):
    def dep(user: User = Depends(current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(403, f"role '{user.role}' may not access this resource")
        return user
    return dep


def can_access(user: User, collection: str) -> bool:
    return collection in ROLE_COLLECTIONS.get(user.role, set())
