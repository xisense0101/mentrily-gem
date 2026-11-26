FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    iproute2 \
    iptables \
    iputils-ping \
    jq \
    netcat-openbsd \
    nmap \
    python3 \
    tcpdump \
    && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --shell /bin/bash learner
USER learner
WORKDIR /home/learner

LABEL org.opencontainers.image.title="Mentrily Cyber Range Sandbox" \
      org.opencontainers.image.description="Pre-cached cybersecurity lab base image built on Depot remote NVMe BuildKit"
