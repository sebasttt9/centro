import time
from functools import wraps
from sqlalchemy.exc import OperationalError, PendingRollbackError
from sqlalchemy.orm import Session


def retry_on_deadlock(max_retries: int = 3, backoff_factor: float = 0.1):
    """
    Decorator que reintenta una función si ocurre un deadlock en MySQL.

    Args:
        max_retries: Número máximo de reintentos (default: 3)
        backoff_factor: Factor de espera exponencial entre reintentos (default: 0.1s)
    """
    def decorator(func):
        @wraps(func)
        def wrapper(*args, **kwargs):
            last_exception = None
            db_session = kwargs.get('db') or (args[1] if len(args) > 1 else None)

            for attempt in range(max_retries + 1):
                try:
                    return func(*args, **kwargs)
                except (OperationalError, PendingRollbackError) as e:
                    is_deadlock = isinstance(e, OperationalError) and e.orig.args[0] == 1213
                    is_pending_rollback = isinstance(e, PendingRollbackError)

                    if is_deadlock or is_pending_rollback:
                        last_exception = e
                        if attempt < max_retries:
                            # Hacer rollback explícito de la sesión antes de reintentar
                            if db_session:
                                try:
                                    db_session.rollback()
                                except Exception:
                                    pass
                            wait_time = backoff_factor * (2 ** attempt)
                            time.sleep(wait_time)
                            continue
                    raise

            # Si llegamos aquí, fue un deadlock pero agotamos reintentos
            raise last_exception

        return wrapper
    return decorator
