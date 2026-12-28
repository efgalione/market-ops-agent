FROM ghcr.io/astral-sh/uv:0.14.0-python3.11-trixie-slim

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PYTHONUNBUFFERED=1

COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

COPY src ./src
RUN uv sync --locked --no-dev \
    && chown -R nobody:nogroup /app

ENV PATH="/app/.venv/bin:${PATH}" \
    HOME=/tmp
USER nobody:nogroup
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn market_ops_ingestion.api.app:app --host 0.0.0.0 --port \"${PORT:-8000}\""]
