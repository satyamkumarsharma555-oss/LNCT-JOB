"""Password hashing, signed session tokens, and HTML sanitization for LMT JOBS."""

import base64
import hashlib
import hmac
import html
from html.parser import HTMLParser
import json
import secrets
import time
from typing import Optional

from .config import TOKEN_TTL_SECONDS, get_secret_key

PBKDF2_ITERATIONS = 120_000

ALLOWED_HTML_TAGS = {
    "p",
    "br",
    "b",
    "strong",
    "i",
    "em",
    "u",
    "ul",
    "ol",
    "li",
    "h3",
    "h4",
}
VOID_HTML_TAGS = {"br"}


def hash_password(password: str) -> str:
    """Hash a plaintext password using PBKDF2-HMAC-SHA256 with a random salt."""
    salt = secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        PBKDF2_ITERATIONS,
    )
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored PBKDF2-HMAC-SHA256 hash."""
    try:
        algorithm, iter_str, salt_hex, hash_hex = stored_hash.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        iterations = int(iter_str)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
    except (ValueError, TypeError):
        return False

    derived = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        iterations,
    )
    return hmac.compare_digest(derived, expected)


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def create_session_token(user_id: int, role: str, secret_key: Optional[str] = None) -> str:
    """Create a signed stateless session token containing user ID, role, and expiry."""
    key = (secret_key or get_secret_key()).encode("utf-8")
    payload = {
        "uid": user_id,
        "role": role,
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
    }
    payload_b64 = _b64url_encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    sig = hmac.new(key, payload_b64.encode("ascii"), hashlib.sha256).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def verify_session_token(token: str, secret_key: Optional[str] = None) -> Optional[dict]:
    """Validate token signature and expiration; returns payload dict or None."""
    if not token or "." not in token:
        return None
    try:
        payload_b64, sig_b64 = token.split(".", 1)
        key = (secret_key or get_secret_key()).encode("utf-8")
        expected_sig = hmac.new(key, payload_b64.encode("ascii"), hashlib.sha256).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, provided_sig):
            return None
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        if not isinstance(payload.get("uid"), int) or not payload.get("role"):
            return None
        return payload
    except Exception:
        return None


class _SafeHTMLSanitizer(HTMLParser):
    """Strip unsafe tags and all attributes while preserving rich-text formatting."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skip_depth = 0
        self._open_stack: list[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        tag = tag.lower()
        if tag in {"script", "style", "iframe", "object", "embed"}:
            self._skip_depth += 1
            return
        if self._skip_depth > 0:
            return
        if tag in {"div"}:
            tag = "p"
        if tag in ALLOWED_HTML_TAGS:
            self.parts.append(f"<{tag}>")
            if tag not in VOID_HTML_TAGS:
                self._open_stack.append(tag)

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag in {"script", "style", "iframe", "object", "embed"}:
            if self._skip_depth > 0:
                self._skip_depth -= 1
            return
        if self._skip_depth > 0:
            return
        if tag == "div":
            tag = "p"
        if tag in ALLOWED_HTML_TAGS and tag not in VOID_HTML_TAGS and tag in self._open_stack:
            while self._open_stack:
                top = self._open_stack.pop()
                self.parts.append(f"</{top}>")
                if top == tag:
                    break

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self.parts.append(html.escape(data, quote=False))

    def get_sanitized(self) -> str:
        while self._open_stack:
            top = self._open_stack.pop()
            self.parts.append(f"</{top}>")
        return "".join(self.parts).strip()


def sanitize_html(raw_html: str) -> str:
    """Sanitize rich-text HTML descriptions to prevent XSS while preserving formatting."""
    if not raw_html:
        return ""
    parser = _SafeHTMLSanitizer()
    parser.feed(raw_html)
    parser.close()
    cleaned = parser.get_sanitized()
    if not cleaned and raw_html.strip():
        return f"<p>{html.escape(raw_html.strip())}</p>"
    return cleaned


def strip_html_tags(raw_html: str) -> str:
    """Return plain text from sanitized HTML for length checks and search indexing."""
    class _TextExtractor(HTMLParser):
        def __init__(self) -> None:
            super().__init__(convert_charrefs=True)
            self.chunks: list[str] = []

        def handle_data(self, data: str) -> None:
            self.chunks.append(data)

    extractor = _TextExtractor()
    extractor.feed(raw_html or "")
    extractor.close()
    return " ".join(" ".join(extractor.chunks).split())
