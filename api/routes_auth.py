"""POST /v1/auth/token."""
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from slowapi.util import get_remote_address

from api.auth import create_token, verify_password
from api.deps import AppState, get_state, limiter

router = APIRouter(prefix="/v1", tags=["auth"])


class TokenRequest(BaseModel):
    username: str
    password: str


@router.post("/auth/token")
@limiter.limit("10/minute", key_func=get_remote_address)  # each attempt costs 200k PBKDF2 iterations
def token(request: Request, body: TokenRequest, state: AppState = Depends(get_state)):
    user = state.users.get(body.username)
    if not verify_password(body.password, user):
        raise HTTPException(401, "invalid credentials")
    s = state.pipeline.settings
    tok, expires_in = create_token(s.jwt_secret, body.username, user["role"], s.jwt_expiry_hours)
    return {"access_token": tok, "role": user["role"], "expires_in": expires_in}
