FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd -u 10001 --create-home review && mkdir /models && chown review /models
COPY care care
COPY migrations migrations
COPY alembic.ini .
USER review
CMD ["sh","-ec","alembic upgrade head && python -m care.seed && exec uvicorn care.main:app --host 0.0.0.0 --port 8000 --no-access-log"]
