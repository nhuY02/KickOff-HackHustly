FROM python:3.11-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY backend/requirements.txt backend/
RUN python -m pip install --no-cache-dir -r backend/requirements.txt
COPY backend/*.py backend/
COPY data/*.json data/
RUN mkdir -p /app/logs && chmod 777 /app/logs
USER 10001
CMD ["sh", "-c", "python -m backend.seed && exec python -m uvicorn backend.main:app --host 0.0.0.0 --port 8000 --no-access-log --no-proxy-headers --no-server-header"]
