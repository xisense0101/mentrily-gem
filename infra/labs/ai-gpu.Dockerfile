FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    git \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir uv

RUN useradd --create-home --shell /bin/bash researcher
USER researcher
WORKDIR /home/researcher

LABEL org.opencontainers.image.title="Mentrily AI Workbench Sandbox" \
      org.opencontainers.image.description="Base AI/ML sandbox image pre-built via Depot for Modal / Kata workers"
