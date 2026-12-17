"""Small relational control plane. Immutable dataset rows and artifacts live separately."""

import os
import time
import hashlib
import secrets
from pathlib import Path
from functools import lru_cache
from sqlalchemy import (
    JSON,
    Column,
    Integer,
    String,
    Boolean,
    Float,
    ForeignKey,
    create_engine,
    select,
)
from sqlalchemy.orm import declarative_base, sessionmaker
from .features import FEATURE_VERSION

engine = create_engine(
    os.getenv("DATABASE_URL", "sqlite:///local.db"), pool_pre_ping=True
)
Session = sessionmaker(bind=engine, expire_on_commit=False)
Base = declarative_base()
ART = Path(os.getenv("MODEL_DIR", "./artifacts"))
DEMO = os.getenv("DEMO_MODE", "false").lower() == "true"
CODE = os.getenv("BUILD_VERSION", "local")


class Data(Base):
    __tablename__ = "dataset"
    id = Column(String, primary_key=True)
    feature = Column(String, nullable=False, default=FEATURE_VERSION)
    rows = Column(JSON, nullable=False)


class User(Base):
    __tablename__ = "accounts"
    name = Column(String, primary_key=True)
    role = Column(String, nullable=False)
    label = Column(String, nullable=False)
    password = Column(String, nullable=False)
    enabled = Column(Boolean, nullable=False, default=True)


class Token(Base):
    __tablename__ = "sessions"
    digest = Column(String, primary_key=True)
    name = Column(ForeignKey("accounts.name"), index=True)
    expires = Column(Float, nullable=False)


class Case(Base):
    __tablename__ = "reviews"
    id = Column(Integer, primary_key=True, autoincrement=False)
    owner = Column(ForeignKey("accounts.name"), index=True)
    revision = Column(Integer, default=0, nullable=False)
    status = Column(String, default="Open", nullable=False)
    intake = Column(JSON, nullable=True)
    received = Column(Float, default=time.time)
    feedback = Column(Boolean, nullable=True)


class Model(Base):
    __tablename__ = "models"
    id = Column(Integer, primary_key=True)
    task = Column(String, nullable=False)
    key = Column(String, nullable=False)
    inputs = Column(String)
    seed = Column(Integer)
    created = Column(Float, default=time.time)
    dataset = Column(ForeignKey("dataset.id"))
    code = Column(String, default=CODE)
    sha = Column(String, nullable=False)
    stats = Column(JSON, nullable=False)
    scores = Column(JSON, nullable=False)
    batch = Column(String, nullable=False)


class Active(Base):
    __tablename__ = "active_models"
    task = Column(String, primary_key=True)
    current = Column(ForeignKey("models.id"), nullable=False)
    previous = Column(ForeignKey("models.id"))


class Job(Base):
    __tablename__ = "jobs"
    id = Column(Integer, primary_key=True)
    created = Column(Float, default=time.time)
    updated = Column(Float, default=time.time)
    config = Column(JSON)
    state = Column(String, default="Queued", index=True)
    done = Column(Integer, default=0)
    user = Column(String)


class Audit(Base):
    __tablename__ = "events"
    id = Column(Integer, primary_key=True)
    created = Column(Float, default=time.time)
    actor = Column(String, nullable=False)
    event = Column(String, nullable=False)
    patient = Column(Integer, index=True)
    detail = Column(String)
    version = Column(Integer)


def record(db, user, event, detail="", pid=None, version=None):
    db.add(Audit(actor=user, event=event, detail=detail, patient=pid, version=version))


def digest(raw):
    return hashlib.sha256(raw.encode()).hexdigest()


def password(raw, salt=None):
    salt = salt or secrets.token_hex(16)
    return (
        salt
        + "."
        + hashlib.scrypt(
            raw.encode(), salt=salt.encode(), n=16384, r=8, p=1, maxmem=67108864
        ).hex()
    )


@lru_cache(maxsize=1)
def data():
    with Session() as db:
        d = db.scalars(select(Data)).one()
        if d.feature != FEATURE_VERSION:
            raise RuntimeError("Incompatible feature version")
        return d.id, {r["id"]: r for r in d.rows}


def session():
    with Session() as db:
        yield db
