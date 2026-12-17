"""HTTP boundary. Never put patient identifiers, request bodies or session cookies in logs."""

import logging
import time
import uuid
import json
from collections import deque
from threading import Lock
import numpy as np
from fastapi import FastAPI, Request, Depends, Header
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.gzip import GZipMiddleware
from . import auth, reviews, management
from .db import Session, data
from .registry import load, active

app = FastAPI(
    title="Treatment review",
    version="1.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url=None,
)
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=4)
log = logging.getLogger("uvicorn.error")
recent = deque(maxlen=1000)
lock = Lock()


@app.middleware("http")
async def boundary(request: Request, call_next):
    rid = uuid.uuid4().hex
    start = time.perf_counter()
    try:
        if (
            request.method not in ("GET", "HEAD")
            and request.headers.get("x-review") != "1"
        ):
            response = JSONResponse({"detail": "X-Review header required."}, 403)
        else:
            response = await call_next(request)
    except Exception as error:
        log.error("request=%s failure=%s", rid, type(error).__name__)
        response = JSONResponse({"detail": "Request failed. Reference " + rid}, 500)
    duration = round((time.perf_counter() - start) * 1000, 2)
    route = getattr(request.scope.get("route"), "path", "unknown")
    with lock:
        recent.append((response.status_code, duration, route))
    log.info(
        json.dumps(
            dict(route=route, status=response.status_code, ms=duration, request=rid)
        )
    )
    response.headers.update(
        {
            "X-Request-ID": rid,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        }
    )
    return response


@app.exception_handler(RequestValidationError)
def validation(request, exc):
    err = exc.errors()[0]
    return JSONResponse(
        dict(detail=" · ".join(map(str, err["loc"])) + " — " + err["msg"]), 422
    )


@app.get("/api/health")
def health():
    with Session() as db:
        models = active(db)
        if len(models) != 2:
            return JSONResponse({"status": "starting"}, 503)
        for m in models.values():
            load(m.sha)
        data()
    return {"status": "ready"}


@app.get("/api/v1/operations")
def operations(u: auth.Admin):
    with lock:
        sample = [r for r in recent if r[2].startswith("/api/v1")]
    return dict(
        count=len(sample),
        errors=sum(r[0] >= 500 for r in sample),
        invalid=sum(400 <= r[0] < 500 for r in sample),
        p95=float(np.percentile([r[1] for r in sample], 95)) if sample else None,
    )


def document_header(
    x_review: str = Header(
        default="1",
        description="Send X-Review: 1 with every POST. The HTTP boundary verifies this before reading the request body.",
    ),
):
    """Advertise the write header to interactive API clients."""


for module in (auth, reviews, management):
    app.include_router(
        module.router, prefix="/api/v1", dependencies=[Depends(document_header)]
    )
