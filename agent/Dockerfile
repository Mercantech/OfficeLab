FROM python:3.12-slim

WORKDIR /app

ARG AGENT_VERSION=dev
ENV AGENT_VERSION=${AGENT_VERSION} \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    PYTHONUTF8=1 \
    PYTHONIOENCODING=utf-8 \
    PYTHONDONTWRITEBYTECODE=1

COPY pyproject.toml ./
RUN pip install --no-cache-dir .

COPY agent ./agent

CMD ["python", "-m", "agent.main"]
