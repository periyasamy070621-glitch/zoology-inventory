"""Lightweight standard-library password hashing and session token helpers.

Uses memory-hard scrypt with unique random salts and SHA-256 session token
digests so neither plain-text passwords nor raw session tokens are ever stored.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets

SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32
SCRYPT_MAXMEM = 64 * 1024 * 1024
PBKDF2_ITERATIONS = 310000
SALT_BYTES = 16

MIN_PASSWORD_LENGTH = 8
USERNAME_RE = re.compile(r"^[A-Za-z0-9._-]{3,40}$")


def hash_password(password: str) -> str:
    """Return a salted scrypt (or pbkdf2_sha256 fallback) password hash string."""
    if not isinstance(password, str) or len(password) < MIN_PASSWORD_LENGTH:
        raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters long.")
    salt = secrets.token_bytes(SALT_BYTES)
    salt_b64 = base64.b64encode(salt).decode("ascii")
    try:
        digest = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=SCRYPT_N,
            r=SCRYPT_R,
            p=SCRYPT_P,
            dklen=SCRYPT_DKLEN,
            maxmem=SCRYPT_MAXMEM,
        )
        hash_b64 = base64.b64encode(digest).decode("ascii")
        return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt_b64}${hash_b64}"
    except (AttributeError, ValueError, OSError):
        digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
        hash_b64 = base64.b64encode(digest).decode("ascii")
        return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt_b64}${hash_b64}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a password against a stored scrypt or pbkdf2_sha256 hash in constant time."""
    if not password or not stored_hash:
        return False
    try:
        parts = stored_hash.split("$")
        if len(parts) == 6 and parts[0] == "scrypt":
            n = int(parts[1])
            r = int(parts[2])
            p = int(parts[3])
            salt = base64.b64decode(parts[4].encode("ascii"))
            expected = base64.b64decode(parts[5].encode("ascii"))
            derived = hashlib.scrypt(
                password.encode("utf-8"),
                salt=salt,
                n=n,
                r=r,
                p=p,
                dklen=len(expected),
                maxmem=SCRYPT_MAXMEM,
            )
            return hmac.compare_digest(derived, expected)
        if len(parts) == 4 and parts[0] == "pbkdf2_sha256":
            iterations = int(parts[1])
            salt = base64.b64decode(parts[2].encode("ascii"))
            expected = base64.b64decode(parts[3].encode("ascii"))
            derived = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
            return hmac.compare_digest(derived, expected)
        return False
    except Exception:
        return False


def generate_session_token() -> tuple[str, str]:
    """Return (raw_token_for_client, sha256_digest_for_database)."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_session_token(raw)


def hash_session_token(raw_token: str) -> str:
    """Hash a raw session token before database lookup or storage."""
    return hashlib.sha256((raw_token or "").encode("utf-8")).hexdigest()


def validate_username(username: str) -> str:
    cleaned = (username or "").strip()
    if not USERNAME_RE.match(cleaned):
        raise ValueError(
            "Username must be 3–40 characters and use only letters, numbers, dots, underscores, or hyphens."
        )
    return cleaned


def validate_password_strength(password: str) -> str:
    if not isinstance(password, str) or len(password) < MIN_PASSWORD_LENGTH:
        raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters long.")
    if len(password) > 128:
        raise ValueError("Password must be 128 characters or fewer.")
    has_letter = any(ch.isalpha() for ch in password)
    has_digit = any(ch.isdigit() for ch in password)
    if not (has_letter and has_digit):
        raise ValueError("Password must include at least one letter and one number.")
    return password
