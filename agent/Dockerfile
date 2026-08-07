FROM python:3.12-slim

WORKDIR /app

ENV LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    PYTHONUTF8=1 \
    PYTHONIOENCODING=utf-8

COPY pyproject.toml ./
RUN pip install --no-cache-dir .

COPY . .

CMD ["python", "-m", "agent.main"]
