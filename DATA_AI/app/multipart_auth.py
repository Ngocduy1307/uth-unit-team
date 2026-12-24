"""Authenticate exact multipart bytes before FastAPI consumes the upload stream."""
from fastapi import HTTPException
from starlette.requests import Request
from starlette.responses import JSONResponse

class MultipartAuthMiddleware:
    def __init__(self, app, *, authenticator, max_request_bytes):
        self.app = app
        self.authenticator = authenticator
        self.max_request_bytes = max_request_bytes

    async def __call__(self, scope, receive, send):
        headers = dict(scope.get("headers", []))
        if (scope.get("type") != "http"
            or not scope.get("path", "").startswith("/api/v1/")
            or not headers.get(b"content-type", b"").lower().startswith(b"multipart/form-data")
            or scope.get("state", {}).get("internal_service_authenticated")):
            await self.app(scope, receive, send)
            return
        # Pre-auth bounded bytes; FastAPI otherwise consumes the multipart stream
        # before route dependencies can verify the HMAC of the exact request.
        parts = []
        size = 0
        while True:
            msg = await receive()
            if msg["type"] == "http.disconnect":
                return
            if msg["type"] != "http.request":
                continue
            chunk = msg.get("body", b"")
            size += len(chunk)
            if size > self.max_request_bytes:
                response = JSONResponse({"detail": "Multipart request exceeds configured limit"}, status_code=413,
                                        headers={"Cache-Control": "no-store"})
                await response(scope, receive, send)
                return
            parts.append(chunk)
            if not msg.get("more_body", False):
                break
        body = b"".join(parts)
        def replay():
            sent = False
            async def read():
                nonlocal sent
                if not sent:
                    sent = True
                    return {"type": "http.request", "body": body, "more_body": False}
                return await receive()
            return read
        try:
            await self.authenticator(Request(scope, receive=replay()))
        except HTTPException as exc:
            response = JSONResponse({"detail": exc.detail}, status_code=exc.status_code,
                                    headers={**(exc.headers or {}), "Cache-Control": "no-store"})
            await response(scope, receive, send)
            return
        await self.app(scope, replay(), send)
