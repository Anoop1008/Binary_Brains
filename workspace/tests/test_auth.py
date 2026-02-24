"""
test_auth.py - Unit tests for auth module
"""

import unittest
from src.auth import hash_password, verify_token, generate_session_id


class TestHashPassword(unittest.TestCase):
    def test_consistent_hash(self):
        h1 = hash_password("secret", "salt1")
        h2 = hash_password("secret", "salt1")
        self.assertEqual(h1, h2)

    def test_different_salt_gives_different_hash(self):
        h1 = hash_password("secret", "salt1")
        h2 = hash_password("secret", "salt2")
        self.assertNotEqual(h1, h2)


class TestGenerateSessionId(unittest.TestCase):
    def test_returns_16_chars(self):
        sid = generate_session_id("user_123")
        self.assertEqual(len(sid), 16)


if __name__ == "__main__":
    unittest.main()
