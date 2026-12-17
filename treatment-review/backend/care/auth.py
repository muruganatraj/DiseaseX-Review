"""Server-side sessions. All write routes require the same-origin app header."""

import os
import time
import secrets
from typing import Annotated
from collections import defaultdict, deque
from threading import Lock
from fastapi import Depends, Request, Response, HTTPException, APIRouter
from sqlalchemy import select, delete
from sqlalchemy.orm import Session
from pydantic import Field
from .db import User, Token, session, password, digest, record, DEMO
from .features import Strict

DB = Annotated[Session, Depends(session)]
router = APIRouter()
TTL = 28800
failures = defaultdict(deque)
lock = Lock()
dummy = password(secrets.token_hex(16))


def optional_user(request: Request, db: DB):
    token = db.get(Token, digest(request.cookies.get("review", "")))
    if token and token.expires > time.time():
        user = db.get(User, token.name)
        if user and user.enabled:
            return user
    return None


def who(request: Request, db: DB):
    user = optional_user(request, db)
    if not user:
        raise HTTPException(401, "Please sign in again.")
    return user


Person = Annotated[User, Depends(who)]


def require_admin(u: Person):
    if u.role != "admin":
        raise HTTPException(403, "Drug A team access required.")
    return u


Admin = Annotated[User, Depends(require_admin)]


class Login(Strict):
    name: str = Field(min_length=1, max_length=48)
    password: str = Field(min_length=1, max_length=128)


def public(u):
    return dict(name=u.name, label=u.label, role=u.role, enabled=u.enabled)


@router.get("/session")
def session_info(request: Request, db: DB):
    u = optional_user(request, db)
    return public(u) if u else None


@router.get("/config")
def config():
    return {"demo": DEMO}


@router.post("/login")
def sign_in(body: Login, response: Response, request: Request, db: DB):
    key = request.client.host if request.client else "local"
    now = time.time()
    with lock:
        bucket = failures[key]
        while bucket and bucket[0] < now - 60:
            bucket.popleft()
        if len(bucket) >= 12:
            raise HTTPException(429, "Wait one minute before trying again.")
    u = db.get(User, body.name)
    expected = u.password if u else dummy
    ok = secrets.compare_digest(
        expected, password(body.password, expected.split(".")[0])
    )
    if not u or not u.enabled or not ok:
        with lock:
            bucket.append(now)
        record(db, "anonymous", "Login denied")
        db.commit()
        raise HTTPException(401, "Check your username and password.")
    raw = secrets.token_urlsafe(32)
    db.execute(
        delete(Token).where(
            (Token.expires < now)
            | (Token.digest == digest(request.cookies.get("review", "")))
        )
    )
    db.add(Token(digest=digest(raw), name=u.name, expires=now + TTL))
    record(db, u.name, "Signed in")
    db.commit()
    response.set_cookie(
        "review",
        raw,
        max_age=TTL,
        httponly=True,
        samesite="strict",
        secure=os.getenv("COOKIE_SECURE") == "true",
    )
    return public(u)


@router.post("/logout")
def sign_out(u: Person, db: DB, request: Request, response: Response):
    db.delete(db.get(Token, digest(request.cookies["review"])))
    record(db, u.name, "Signed out")
    db.commit()
    response.delete_cookie("review")
    return {"ok": True}


@router.get("/users")
def users(db: DB, u: Admin):
    return [public(a) for a in db.scalars(select(User).order_by(User.name))]


@router.post("/users/{name}/toggle")
def toggle(name: str, db: DB, u: Admin):
    target = db.get(User, name, with_for_update=True)
    if not target or target.role != "physician":
        raise HTTPException(400, "Select a physician.")
    target.enabled = not target.enabled
    db.execute(delete(Token).filter_by(name=name))
    record(db, u.name, "Enabled" if target.enabled else "Disabled", target.name)
    db.commit()
    return public(target)
