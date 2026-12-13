"""Demo-user auth: PBKDF2-SHA256 password hashes and HS256 JWTs (sub + role claims)."""
import hashlib
import hmac
import secrets
import time

import jwt

ITERATIONS = 200_000
ALGORITHM = "HS256"


def hash_password(password: str, salt: bytes | None = None, iterations: int = ITERATIONS) -> dict:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return {"salt": salt.hex(), "hash": digest.hex(), "iterations": iterations}


_DUMMY = hash_password("dummy-password-for-timing")


def verify_password(password: str, record: dict | None) -> bool:
    """Constant-time check; an unknown user still pays for one PBKDF2 so timing does not reveal usernames."""
    rec = record or _DUMMY
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(rec["salt"]),
                                 int(rec["iterations"]))
    ok = hmac.compare_digest(digest.hex(), rec["hash"])
    return ok and record is not None


def create_token(secret: str, username: str, role: str, expiry_hours: int) -> tuple[str, int]:
    now = int(time.time())
    expires_in = expiry_hours * 3600
    token = jwt.encode({"sub": username, "role": role, "iat": now, "exp": now + expires_in}, secret,
                       algorithm=ALGORITHM)
    return token, expires_in


def decode_token(secret: str, token: str) -> dict:
    """Raises jwt.PyJWTError on a bad, expired or tampered token."""
    return jwt.decode(token, secret, algorithms=[ALGORITHM], options={"require": ["sub", "role", "exp"]})
