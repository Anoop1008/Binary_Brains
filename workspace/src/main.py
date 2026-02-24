"""
main.py - Entry point for the DevGuard workspace sample app
"""

from auth import hash_password, generate_session_id
from utils import format_response, log_event


def handle_login(username: str, password: str, password_hash_db: dict) -> dict:
    """Process a login request."""
    stored_hash = password_hash_db.get(username)
    if not stored_hash:
        log_event("login_failed", {"username": username, "reason": "user_not_found"})
        return format_response(success=False, message="Invalid credentials")
    
    # TODO: add salt from user record
    computed = hash_password(password, salt="static-salt")
    if computed != stored_hash:
        log_event("login_failed", {"username": username, "reason": "wrong_password"})
        return format_response(success=False, message="Invalid credentials")
    
    session_id = generate_session_id(username)
    log_event("login_success", {"username": username, "session": session_id})
    return format_response(success=True, data={"session_id": session_id})


if __name__ == "__main__":
    mock_db = {"alice": hash_password("password123", "static-salt")}
    result = handle_login("alice", "password123", mock_db)
    print(result)
