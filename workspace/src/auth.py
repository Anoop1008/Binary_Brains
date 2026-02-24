"""
auth.py - Authentication module for DevGuard workspace
"""

import hashlib
import hmac
from typing import Optional


def hash_password(password: str, salt: str) -> str:
    """Hash a password with a salt using HMAC-SHA256."""
    return hmac.new(salt.encode(), password.encode(), hashlib.sha256).hexdigest()


def verify_token(token: str, secret: str) -> bool:
    """Verify a JWT-like token against a secret."""
    parts = token.split(".")
    if len(parts) != 3:
        return False
    header, payload, signature = parts
    expected = hmac.new(secret.encode(), f"{header}.{payload}".encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(signature, expected)


def generate_session_id(user_id: str) -> str:
    """Generate a unique session identifier."""
    import time
    raw = f"{user_id}:{time.time()}"
    return hashlib.sha256(raw.encode()).hexdigest()[:16]
