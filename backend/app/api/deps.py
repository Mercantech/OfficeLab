from secrets import compare_digest
from uuid import UUID

import jwt
from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import settings

bearer = HTTPBearer(auto_error=False)
# Look up kid in a short-lived, trusted key set. An unknown kid must not
# force a fresh outbound JWKS request on every unauthenticated API call.
jwks = jwt.PyJWKClient(
    settings.jwks_uri,
    lifespan=60,
    timeout=5,
    headers={"User-Agent": "OfficeLab/1.0 (+https://office.mercantec.tech)", "Accept": "application/json"},
)


def require_owner(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> UUID:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if not credentials:
        raise unauthorized
    try:
        token = credentials.credentials
        header = jwt.get_unverified_header(token)
        kid = header.get("kid")
        if not isinstance(kid, str) or not kid or header["alg"] != "RS256":
            raise unauthorized
        key = next((key for key in jwks.get_signing_keys() if key.key_id == kid), None)
        if not key or key.algorithm_name != "RS256":
            raise unauthorized
        claims = jwt.decode(
            token,
            key=key.key,
            algorithms=["RS256"],
            issuer=settings.auth_issuer,
            audience=settings.auth_audience,
            options={"require": ["iss", "aud", "exp", "sub"]},
        )
        subject = UUID(claims["sub"])
    except jwt.PyJWKClientError as exc:
        raise HTTPException(status_code=503, detail="Authentication temporarily unavailable") from exc
    except (jwt.PyJWTError, KeyError, ValueError, TypeError) as exc:
        raise unauthorized from exc

    if subject not in settings.allowed_subjects:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    return subject


def require_agent_api_key(x_api_key: str | None = Header(default=None, alias="X-API-Key")) -> str:
    if x_api_key and x_api_key.isascii():
        for server_id, secret in settings.agent_keys_json.items():
            if compare_digest(x_api_key, secret.get_secret_value()):
                return server_id
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid agent credentials")
