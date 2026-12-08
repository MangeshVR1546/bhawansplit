"""Thread-safe in-memory sliding-window rate limiter for auth endpoints."""

from collections import defaultdict, deque
import threading
import time
from fastapi import HTTPException, Request, status

_lock = threading.Lock()
_buckets: dict[str, deque[float]] = defaultdict(deque)


def check_rate_limit(request: Request, scope: str, max_requests: int, window_seconds: int) -> None:
    """Enforce a sliding-window rate limit per client IP and endpoint scope."""
    client_ip = request.client.host if request.client else "unknown"
    key = f"{scope}:{client_ip}"
    now = time.monotonic()
    cutoff = now - window_seconds

    with _lock:
        q = _buckets[key]
        while q and q[0] <= cutoff:
            q.popleft()
        if len(q) >= max_requests:
            retry_after = max(1, int(window_seconds - (now - q[0])))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Too many attempts. Please wait {retry_after} seconds and try again.",
                headers={"Retry-After": str(retry_after)},
            )
        q.append(now)


def reset_rate_limits() -> None:
    """Clear all rate-limit buckets (used by automated tests)."""
    with _lock:
        _buckets.clear()
