# Container image for hosting (e.g. Hugging Face Spaces, Docker SDK). CPU-only PyTorch.
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 1000 user
WORKDIR /app
COPY backend/requirements.txt backend/requirements-ai.txt backend/
RUN pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir -r backend/requirements.txt -r backend/requirements-ai.txt
COPY --chown=user . .
USER user
ENV RG_HOST=0.0.0.0 RG_PORT=7860 YOLO_CONFIG_DIR=/tmp/Ultralytics
EXPOSE 7860
WORKDIR /app/backend
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${RG_PORT}"]
