"""
utils.py - Utility helpers for the DevGuard workspace sample app
"""

import json
from datetime import datetime


def format_response(success: bool, message: str = "", data: dict = None) -> dict:
    """Standard API response format."""
    return {
        "success": success,
        "message": message,
        "data": data or {},
        "timestamp": datetime.utcnow().isoformat()
    }


def log_event(event_type: str, payload: dict) -> None:
    """Log a structured event."""
    entry = {
        "type": event_type,
        "payload": payload,
        "ts": datetime.utcnow().isoformat()
    }
    print(f"[EVENT] {json.dumps(entry)}")


def sanitize_input(text: str) -> str:
    """Basic input sanitization."""
    dangerous = ["<script>", "javascript:", "eval(", "exec("]
    cleaned = text
    for pattern in dangerous:
        cleaned = cleaned.replace(pattern, "[REMOVED]")
    return cleaned
