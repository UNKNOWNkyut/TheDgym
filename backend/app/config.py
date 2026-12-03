import ipaddress
import logging
import os
import re
from pathlib import Path
from typing import List, Optional, Set, Tuple, Union
from urllib.parse import urlparse

ProxyNetwork = Union[ipaddress.IPv4Network, ipaddress.IPv6Network]

logger = logging.getLogger("dgym.security")

base_dir = Path(__file__).resolve().parent.parent
try:
    from dotenv import load_dotenv

    # Search for .env file in cwd, backend directory, or root directory
    for p in (Path(".env"), base_dir / ".env", base_dir.parent / ".env"):
        if p.is_file():
            load_dotenv(dotenv_path=p, override=False)
            break
except ImportError:
    pass

_ALLOWED_ENVIRONMENTS = {"development", "test", "staging", "production"}
_DEFAULT_DEV_SECRET = "dgym-ultra-secure-jwt-secret-key-rosario-batangas-2026-32chars"
_UNSAFE_JWT_SECRETS = {
    "",
    _DEFAULT_DEV_SECRET,
    "REPLACE_WITH_64_CHAR_RANDOM_SECRET_IN_PRODUCTION",
}
_DEV_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
]
DEV_CORS_ORIGIN_REGEX = (
    r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$"
)
_DEV_CORS_ORIGIN_RE = re.compile(DEV_CORS_ORIGIN_REGEX, re.IGNORECASE)


def _split_csv(raw: str) -> List[str]:
    return [item.strip() for item in raw.split(",") if item.strip()]


def _parse_proxy_networks(entries: Set[str]) -> Tuple[ProxyNetwork, ...]:
    networks: List[ProxyNetwork] = []
    for entry in entries:
        try:
            networks.append(ipaddress.ip_network(entry, strict=False))
        except ValueError:
            logger.warning("Ignoring invalid TRUSTED_PROXY_IPS entry: %r", entry)
    return tuple(networks)


class Settings:
    PROJECT_NAME: str = "The DGym API"
    VERSION: str = "1.0.0"

    def __init__(self) -> None:
        self.ENVIRONMENT: str = os.getenv("ENVIRONMENT", "").lower().strip()

        # Database: defaults to async SQLite only for local development/testing
        raw_db_url = os.getenv("DATABASE_URL", "").strip()
        self.DATABASE_URL: str = raw_db_url or (
            f"sqlite+aiosqlite:///{base_dir / 'dgym.db'}"
            if self.ENVIRONMENT in ("development", "test")
            else ""
        )

        # JWT Settings (Check 25 & 26)
        raw_jwt = os.getenv("JWT_SECRET_KEY", "").strip()
        self.JWT_SECRET_KEY: str = raw_jwt or (
            _DEFAULT_DEV_SECRET if self.ENVIRONMENT == "development" else ""
        )
        raw_bio_hmac = os.getenv("BIOMETRIC_HMAC_SECRET", "").strip()
        self.BIOMETRIC_HMAC_SECRET: str = raw_bio_hmac or self.JWT_SECRET_KEY
        self.JWT_ALGORITHM: str = "HS256"
        self.JWT_ISSUER: str = os.getenv("JWT_ISSUER", "thedgym-api")
        self.JWT_AUDIENCE: str = os.getenv("JWT_AUDIENCE", "thedgym-client")
        self.ACCESS_TOKEN_EXPIRE_MINUTES: int = int(
            os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "480")
        )  # 8 hours

        # Request Resource Ceiling (Check 64)
        self.MAX_REQUEST_BODY_BYTES: int = int(
            os.getenv("MAX_REQUEST_BODY_BYTES", str(6 * 1024 * 1024))
        )

        # Trusted reverse-proxy IPs or CIDRs permitted to supply X-Forwarded-For (`ANTIGRAV-05`)
        self.TRUSTED_PROXY_IPS: Set[str] = set(
            _split_csv(os.getenv("TRUSTED_PROXY_IPS", "127.0.0.1,::1"))
        )
        self.TRUSTED_PROXY_NETWORKS: Tuple[ProxyNetwork, ...] = _parse_proxy_networks(
            self.TRUSTED_PROXY_IPS
        )

        # Google OAuth Settings
        self.GOOGLE_CLIENT_ID: str = os.getenv("GOOGLE_CLIENT_ID", "")
        self.GOOGLE_CLIENT_SECRET: str = os.getenv("GOOGLE_CLIENT_SECRET", "")

        # Xendit Payment Gateway Verification
        self.XENDIT_WEBHOOK_VERIFICATION_TOKEN: str = os.getenv(
            "XENDIT_WEBHOOK_VERIFICATION_TOKEN", ""
        ).strip()

        # External Biometric & OCR Cloud APIs (Free-tier REST integrations)
        self.OCR_SPACE_API_KEY: str = os.getenv("OCR_SPACE_API_KEY", "").strip()
        self.FACEPP_API_KEY: str = os.getenv("FACEPP_API_KEY", "").strip()
        self.FACEPP_API_SECRET: str = os.getenv("FACEPP_API_SECRET", "").strip()
        self.FACEPP_API_BASE_URL: str = (
            os.getenv("FACEPP_API_BASE_URL", "https://api-us.faceplusplus.com/facepp/v3")
            .strip()
            .rstrip("/")
        )
        # Temporary development toggle to bypass Face ID & Valid ID verification (forbidden in production)
        self.DISABLE_BIOMETRIC_VERIFICATION: bool = os.getenv(
            "DISABLE_BIOMETRIC_VERIFICATION", ""
        ).lower().strip() in ("1", "true", "yes", "on")

        # CORS (Check 27): fallback to RENDER_EXTERNAL_URL on Render or localhost in dev/testing
        render_external_url = os.getenv("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
        render_origins = (
            [render_external_url]
            if (
                render_external_url
                and "*" not in render_external_url
                and render_external_url.lower().startswith(("http://", "https://"))
            )
            else []
        )
        env_origins = _split_csv(os.getenv("CORS_ORIGINS", ""))
        if env_origins:
            self.CORS_ORIGINS: List[str] = env_origins
        elif render_origins:
            self.CORS_ORIGINS = render_origins
        elif self.ENVIRONMENT in ("development", "test"):
            self.CORS_ORIGINS = list(_DEV_CORS_ORIGINS)
        else:
            self.CORS_ORIGINS = []

        # Password Reset & Optional SMTP Delivery
        default_frontend = (
            self.CORS_ORIGINS[0].rstrip("/")
            if self.CORS_ORIGINS
            else "http://127.0.0.1:5173"
        )
        self.FRONTEND_URL: str = (
            os.getenv("FRONTEND_URL", "").strip().rstrip("/") or default_frontend
        )
        self.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES: int = max(
            5, int(os.getenv("PASSWORD_RESET_TOKEN_EXPIRE_MINUTES", "30"))
        )
        self.SMTP_HOST: str = os.getenv("SMTP_HOST", "").strip()
        self.SMTP_PORT: int = int(os.getenv("SMTP_PORT", "587"))
        self.SMTP_USERNAME: str = os.getenv("SMTP_USERNAME", "").strip()
        self.SMTP_PASSWORD: str = os.getenv("SMTP_PASSWORD", "").strip()
        self.SMTP_FROM_EMAIL: str = (
            os.getenv("SMTP_FROM_EMAIL", "").strip()
            or self.SMTP_USERNAME
            or "noreply@thedgym.local"
        )
        self.SMTP_USE_TLS: bool = (
            os.getenv("SMTP_USE_TLS", "true").lower().strip()
            in ("1", "true", "yes", "on")
        )
        self.EMAIL_FROM_NAME: str = (
            os.getenv("EMAIL_FROM_NAME", "The DGym").strip() or "The DGym"
        )
        self.BREVO_API_KEY: str = os.getenv("BREVO_API_KEY", "").strip()
        self.RESEND_API_KEY: str = os.getenv("RESEND_API_KEY", "").strip()


def validate_settings(cfg: Settings) -> None:
    if cfg.ENVIRONMENT not in _ALLOWED_ENVIRONMENTS:
        allowed = ", ".join(sorted(_ALLOWED_ENVIRONMENTS))
        raise RuntimeError(
            f"[ANTIGRAV-01] ENVIRONMENT='{cfg.ENVIRONMENT}' is missing or invalid. "
            f"Set ENVIRONMENT explicitly to one of: {allowed}."
        )

    is_weak = cfg.JWT_SECRET_KEY in _UNSAFE_JWT_SECRETS or len(cfg.JWT_SECRET_KEY) < 32
    if cfg.ENVIRONMENT != "development" and is_weak:
        raise RuntimeError(
            f"[ANTIGRAV-01] Refusing to start in ENVIRONMENT='{cfg.ENVIRONMENT}' with a default, "
            "placeholder, or <32-character JWT_SECRET_KEY. Configure a strong random JWT_SECRET_KEY."
        )
    if is_weak:
        logger.warning(
            "Using fallback development JWT_SECRET_KEY; set JWT_SECRET_KEY in backend/.env."
        )

    is_bio_weak = (
        cfg.BIOMETRIC_HMAC_SECRET in _UNSAFE_JWT_SECRETS
        or len(cfg.BIOMETRIC_HMAC_SECRET) < 32
    )
    if cfg.ENVIRONMENT != "development" and is_bio_weak:
        raise RuntimeError(
            f"[ANTIGRAV-01] Refusing to start in ENVIRONMENT='{cfg.ENVIRONMENT}' with a default, "
            "placeholder, or <32-character BIOMETRIC_HMAC_SECRET."
        )

    if cfg.ACCESS_TOKEN_EXPIRE_MINUTES <= 0:
        raise RuntimeError(
            "[ANTIGRAV-01] ACCESS_TOKEN_EXPIRE_MINUTES must be a positive integer."
        )

    if cfg.ENVIRONMENT == "staging" and not cfg.DATABASE_URL:
        raise RuntimeError(
            "[ANTIGRAV-01] Refusing to start in ENVIRONMENT='staging' without DATABASE_URL."
        )

    if cfg.ENVIRONMENT == "production":
        errors: List[str] = []
        if not cfg.DATABASE_URL or cfg.DATABASE_URL.lower().startswith("sqlite"):
            errors.append("DATABASE_URL must be configured for PostgreSQL (SQLite is forbidden)")
        if not cfg.CORS_ORIGINS or "*" in cfg.CORS_ORIGINS:
            errors.append("CORS_ORIGINS must specify explicit allowed origins without '*'")
        if not cfg.XENDIT_WEBHOOK_VERIFICATION_TOKEN:
            errors.append("XENDIT_WEBHOOK_VERIFICATION_TOKEN must be configured")
        if cfg.ACCESS_TOKEN_EXPIRE_MINUTES >= 1440:
            errors.append("ACCESS_TOKEN_EXPIRE_MINUTES must be under 1440 minutes (24 hours)")
        if cfg.DISABLE_BIOMETRIC_VERIFICATION:
            errors.append("DISABLE_BIOMETRIC_VERIFICATION must not be enabled in production")
        if errors:
            raise RuntimeError(
                "[ANTIGRAV-01] Refusing to start in ENVIRONMENT='production': "
                + "; ".join(errors)
                + "."
            )


def is_trusted_proxy(ip_str: str, cfg: Optional[Settings] = None) -> bool:
    """Return True if *ip_str* matches a configured trusted proxy IP or CIDR subnet."""
    resolved_cfg = cfg or settings
    if ip_str in resolved_cfg.TRUSTED_PROXY_IPS:
        return True
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return any(addr in network for network in resolved_cfg.TRUSTED_PROXY_NETWORKS)


def is_allowed_origin(origin: Optional[str], cfg: Optional[Settings] = None) -> bool:
    """Validate an HTTP/WebSocket Origin header against explicit CORS origins (plus dev LAN regex)."""
    if not origin:
        return False
    cleaned = origin.strip().rstrip("/")
    parsed = urlparse(cleaned)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc or parsed.path or parsed.query:
        return False

    resolved_cfg = cfg or settings
    target_pair = (parsed.scheme.lower(), parsed.netloc.lower())
    for allowed in resolved_cfg.CORS_ORIGINS:
        allowed_parsed = urlparse(allowed.strip().rstrip("/"))
        if (allowed_parsed.scheme.lower(), allowed_parsed.netloc.lower()) == target_pair:
            return True

    if resolved_cfg.ENVIRONMENT != "production" and _DEV_CORS_ORIGIN_RE.fullmatch(cleaned):
        return True
    return False


settings = Settings()
validate_settings(settings)
