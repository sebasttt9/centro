"""
In-memory rate limiter and brute-force IP blocker for login endpoints.
- Max 10 login requests per IP per minute (rate limiting).
- After 5 consecutive failed attempts within 15 minutes, the IP is blocked
  for 15 minutes (brute-force protection).
"""

import time
import threading
import os
from pathlib import Path
import json
from collections import deque
from typing import Deque
from app.settings import settings

try:
    import redis
except Exception:  # pragma: no cover - optional dependency
    redis = None

# Thread-safe lock for shared state
_lock = threading.Lock()

# ip -> deque of request timestamps (unix float) within the sliding window
_request_window: dict[str, Deque[float]] = {}

# ip -> (fail_count, first_fail_timestamp)
_fail_tracker: dict[str, tuple[int, float]] = {}

# ip -> unblock_at timestamp
_blocked_ips: dict[str, float] = {}
_raw_state_file = os.getenv("RATE_LIMIT_STATE_FILE", "").strip()
_state_file: Path | None = Path(_raw_state_file) if _raw_state_file else None

# Tuning constants
RATE_WINDOW_SECONDS = 60      # sliding window for rate limiting
MAX_REQUESTS_PER_WINDOW = 10  # max login requests per IP per window
FAIL_WINDOW_SECONDS = 900     # 15 min window for consecutive failures
MAX_FAILS_BEFORE_BLOCK = 5    # consecutive failures that trigger a block
BLOCK_DURATION_SECONDS = 900  # 15 min block duration


_redis_client = None


def _get_redis_client():
    global _redis_client
    if _redis_client is not None:
        return _redis_client
    if not settings.RATE_LIMIT_REDIS_URL or redis is None:
        return None
    _redis_client = redis.Redis.from_url(settings.RATE_LIMIT_REDIS_URL, decode_responses=True)
    return _redis_client


def _redis_prefix(ip: str) -> str:
    return f"{settings.RATE_LIMIT_REDIS_PREFIX}:{ip}"


def _redis_check_rate_limit(ip: str, now: float) -> tuple[bool, str]:
    client = _get_redis_client()
    if client is None:
        return True, ""

    prefix = _redis_prefix(ip)
    blocked_key = f"{prefix}:blocked"
    req_key = f"{prefix}:requests"

    blocked_ttl = client.ttl(blocked_key)
    if blocked_ttl and blocked_ttl > 0:
        return False, f"Bloqueo por intentos fallidos. Intente en {blocked_ttl} segundos."

    member = f"{now:.6f}"
    cutoff = now - RATE_WINDOW_SECONDS
    pipe = client.pipeline()
    pipe.zremrangebyscore(req_key, "-inf", cutoff)
    pipe.zadd(req_key, {member: now})
    pipe.zcard(req_key)
    pipe.expire(req_key, RATE_WINDOW_SECONDS + 5)
    _, _, count, _ = pipe.execute()

    if int(count) > MAX_REQUESTS_PER_WINDOW:
        oldest = client.zrange(req_key, 0, 0, withscores=True)
        if oldest:
            retry_in = int(max(1, RATE_WINDOW_SECONDS - (now - float(oldest[0][1]))))
        else:
            retry_in = RATE_WINDOW_SECONDS
        return False, f"Demasiadas solicitudes. Intente en {retry_in} segundos."
    return True, ""


def _redis_record_login_result(ip: str, success: bool, now: float) -> None:
    client = _get_redis_client()
    if client is None:
        return

    prefix = _redis_prefix(ip)
    fail_count_key = f"{prefix}:fail_count"
    blocked_key = f"{prefix}:blocked"

    if success:
        client.delete(fail_count_key, blocked_key)
        return

    fails = int(client.incr(fail_count_key))
    if fails == 1:
        client.expire(fail_count_key, FAIL_WINDOW_SECONDS)
    if fails >= MAX_FAILS_BEFORE_BLOCK:
        client.setex(blocked_key, BLOCK_DURATION_SECONDS, str(int(now + BLOCK_DURATION_SECONDS)))
        client.delete(fail_count_key)


def _redis_get_attempts_remaining(ip: str) -> int | None:
    client = _get_redis_client()
    if client is None:
        return None
    prefix = _redis_prefix(ip)
    blocked_key = f"{prefix}:blocked"
    fail_count_key = f"{prefix}:fail_count"
    blocked_ttl = client.ttl(blocked_key)
    if blocked_ttl and blocked_ttl > 0:
        return 0
    raw = client.get(fail_count_key)
    fails = int(raw) if raw and raw.isdigit() else 0
    return max(0, MAX_FAILS_BEFORE_BLOCK - fails)


def _rate_limit_disabled() -> bool:
    value = os.getenv("RATE_LIMIT_DISABLED", "").strip().lower()
    return value in {"1", "true", "yes", "on"}


def reset_rate_limit_state() -> None:
    with _lock:
        _request_window.clear()
        _fail_tracker.clear()
        _blocked_ips.clear()
        if _state_file:
            try:
                _state_file.unlink(missing_ok=True)
            except Exception:
                pass


def _save_state() -> None:
    if not _state_file:
        return
    try:
        _state_file.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "request_window": {ip: list(ts) for ip, ts in _request_window.items()},
            "fail_tracker": {ip: [count, first_fail] for ip, (count, first_fail) in _fail_tracker.items()},
            "blocked_ips": _blocked_ips,
        }
        _state_file.write_text(json.dumps(payload), encoding="utf-8")
    except Exception:
        pass     


def _load_state() -> None:
    if not _state_file or not _state_file.exists():
        return
    try:
        payload = json.loads(_state_file.read_text(encoding="utf-8"))
        req = payload.get("request_window", {})
        fail = payload.get("fail_tracker", {})
        blocked = payload.get("blocked_ips", {})
        _request_window.clear()
        for ip, values in req.items():
            _request_window[ip] = deque(float(v) for v in values if isinstance(v, (int, float)))
        _fail_tracker.clear()
        for ip, values in fail.items():
            if isinstance(values, list) and len(values) == 2:
                _fail_tracker[ip] = (int(values[0]), float(values[1]))
        _blocked_ips.clear()
        for ip, until in blocked.items():
            if isinstance(until, (int, float)):
                _blocked_ips[ip] = float(until)
    except Exception:
        pass


def _purge_old_requests(ip: str, now: float) -> None:
    """Remove request timestamps outside the current sliding window."""
    window = _request_window.get(ip)
    if window:
        cutoff = now - RATE_WINDOW_SECONDS
        while window and window[0] < cutoff:
            window.popleft()


def check_rate_limit(ip: str) -> tuple[bool, str]:
    """
    Returns (allowed: bool, reason: str).
    Call BEFORE processing a login request.
    """
    if _rate_limit_disabled():
        return True, ""

    now = time.time()
    try:
        redis_result = _redis_check_rate_limit(ip, now)
        if _get_redis_client() is not None:
            return redis_result
    except Exception:
        # Fallback to in-memory limiter if Redis is temporarily unavailable.
        pass

    with _lock:
        _load_state()
        # 1. Check if IP is blocked
        unblock_at = _blocked_ips.get(ip, 0.0)
        if now < unblock_at:
            remaining = int(unblock_at - now)
            return False, f"Bloqueado por intentos fallidos. Intente en {remaining} segundos."

        # 2. Rate limiting - sliding window
        if ip not in _request_window:
            _request_window[ip] = deque()
        _purge_old_requests(ip, now)
        if len(_request_window[ip]) >= MAX_REQUESTS_PER_WINDOW:
            oldest = _request_window[ip][0]
            retry_in = int(RATE_WINDOW_SECONDS - (now - oldest)) + 1
            return False, f"Demasiadas solicitudes. Intente en {retry_in} segundos."

        # Record this request
        _request_window[ip].append(now)
        _save_state()

    return True, ""


def record_login_result(ip: str, success: bool) -> None:
    """
    Call AFTER a login attempt with the result.
    Tracks consecutive failures and blocks the IP when the threshold is reached.
    """
    if _rate_limit_disabled():
        return

    now = time.time()
    try:
        _redis_record_login_result(ip, success, now)
        if _get_redis_client() is not None:
            return
    except Exception:
        # Fallback to in-memory tracker if Redis is temporarily unavailable.
        pass

    with _lock:
        _load_state()
        if success:
            # Reset failure counter on successful login
            _fail_tracker.pop(ip, None)
            _blocked_ips.pop(ip, None)
            _save_state()
            return

        # Record failure
        fail_count, first_fail = _fail_tracker.get(ip, (0, now))

        # Reset window if the first failure is too old
        if now - first_fail > FAIL_WINDOW_SECONDS:
            fail_count = 0
            first_fail = now

        fail_count += 1
        _fail_tracker[ip] = (fail_count, first_fail)

        if fail_count >= MAX_FAILS_BEFORE_BLOCK:
            _blocked_ips[ip] = now + BLOCK_DURATION_SECONDS
            # Reset counter after blocking so it restarts after the block expires
            _fail_tracker.pop(ip, None)
        _save_state()


def get_login_attempts_remaining(ip: str) -> int:
    """Return remaining failed attempts before brute-force block is triggered."""
    if _rate_limit_disabled():
        return MAX_FAILS_BEFORE_BLOCK

    try:
        redis_remaining = _redis_get_attempts_remaining(ip)
        if redis_remaining is not None:
            return redis_remaining
    except Exception:
        pass

    now = time.time()
    with _lock:
        _load_state()
        unblock_at = _blocked_ips.get(ip, 0.0)
        if now < unblock_at:
            return 0

        fail_count, first_fail = _fail_tracker.get(ip, (0, now))
        if now - first_fail > FAIL_WINDOW_SECONDS:
            fail_count = 0
        return max(0, MAX_FAILS_BEFORE_BLOCK - fail_count)
