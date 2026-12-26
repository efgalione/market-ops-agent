"""Local smoke script for Phase 3A deterministic analytics and FastAPI REST bridge.

Prerequisites:
    1. Start PostgreSQL + pgvector: `docker compose up -d`
    2. (Optional, for `/v1/evidence/search`) Export `GEMINI_API_KEY` and ingest fixtures:
       `uv run python examples/ingest_smoke.py`
    3. Run in-process (uses FastAPI TestClient against PostgreSQL):
       `uv run python examples/analytics_api_smoke.py`
    4. Or run against a live Uvicorn server:
       `uv run uvicorn market_ops_ingestion.api.app:app --reload --port 8000`
       `uv run python examples/analytics_api_smoke.py --base-url http://127.0.0.1:8000`
"""

import argparse
import os
import sys

import httpx
from fastapi.testclient import TestClient

from market_ops_ingestion.api import create_app

_USE_COLOR = sys.stdout.isatty() and not os.getenv("NO_COLOR")


def _c(code: str, text: str) -> str:
    return f"\033[{code}m{text}\033[0m" if _USE_COLOR else text


def _header(method: str, path: str, status_code: int | None = None) -> None:
    label = _c("1;36", f"{method} {path}")
    if status_code is None:
        badge = _c("1;33", "[SKIP]")
    elif 200 <= status_code < 300:
        badge = _c("1;32", f"[{status_code} OK]")
    else:
        badge = _c("1;31", f"[{status_code} ERR]")
    print(f"\n{badge} {label}")


def _kv(key: str, value: object) -> None:
    print(f"  {_c('2', f'{key}:')} {value}")


def _run_smoke(client: httpx.Client | TestClient) -> None:
    print(_c("1;35", "=== Market Ops Phase 3A Smoke Test ==="))

    health_resp = client.get("/health")
    health = health_resp.json()
    _header("GET", "/health", health_resp.status_code)
    _kv("status", _c("32", health["status"]))
    _kv("db_configured", health["db_configured"])
    _kv("retriever_configured", health["retriever_configured"])

    history = client.post(
        "/v1/analytics/price-history",
        json={"canonical_name": "Whole Milk UHT", "lookback_days": 365},
    )
    _header("POST", "/v1/analytics/price-history", history.status_code)
    if history.is_success:
        data = history.json()
        unit = f"{data['currency']}/{data['canonical_unit']}"
        _kv("item", _c("1", data["canonical_name"]))
        _kv("observations", data["observation_count"])
        stats = (
            f"{data['min_unit_price']} / {data['median_unit_price']} / "
            f"{data['max_unit_price']} {unit}"
        )
        _kv("min / median / max", stats)
        _kv("latest", _c("1;33", f"{data['latest_unit_price']} {unit}"))
    else:
        _kv("detail", _c("31", history.text))

    split = client.post(
        "/v1/analytics/basket-split",
        json={
            "items": [
                {"canonical_name": "Whole Milk UHT", "quantity": "2", "unit": "l"},
                {"canonical_name": "Long-Grain White Rice", "quantity": "2", "unit": "kg"},
            ],
            "currency": "UYU",
            "max_merchants": 3,
            "lookback_days": 365,
        },
    )
    _header("POST", "/v1/analytics/basket-split", split.status_code)
    if split.is_success:
        data = split.json()
        _kv("total_cost", _c("1;32", f"{data['total_cost']} {data['currency']}"))
        _kv("estimated_savings", f"{data['estimated_savings']} {data['currency']}")
        _kv("merchants_used", ", ".join(data["merchants_used"]) or "none")
        for alloc in data["allocations"]:
            print(
                f"    {_c('32', '✓')} {alloc['canonical_name']} "
                f"({alloc['requested_quantity']} {alloc['requested_unit']}) -> "
                f"{_c('1', alloc['merchant'])} @ {alloc['estimated_cost']} {data['currency']}"
            )
        for missing in data["uncovered_items"]:
            name = missing["canonical_name"] or missing["canonical_item_id"]
            print(f"    {_c('33', '!')} {name} (uncovered: {missing['reason']})")
    else:
        _kv("detail", _c("31", split.text))

    spike = client.post(
        "/v1/analytics/price-spike",
        json={"canonical_name": "Whole Milk UHT", "lookback_days": 365},
    )
    _header("POST", "/v1/analytics/price-spike", spike.status_code)
    if spike.is_success:
        data = spike.json()
        status_color = (
            "31" if data["is_spike"] else ("33" if data["status"] == "insufficient_data" else "32")
        )
        _kv("status", _c(status_color, f"{data['status']} (is_spike={data['is_spike']})"))
        _kv("latest_unit_price", data["latest_unit_price"])
        _kv("baseline_median", f"{data['baseline_median']} (n={data['baseline_count']})")
        _kv("reason", data["reason"])
    else:
        _kv("detail", _c("31", spike.text))

    if health.get("retriever_configured"):
        search = client.post(
            "/v1/evidence/search",
            json={"query": "milk", "top_k": 3},
        )
        _header("POST", "/v1/evidence/search", search.status_code)
        if search.is_success:
            hits = search.json()["items"]
            _kv("hits", len(hits))
            for idx, hit in enumerate(hits, start=1):
                score_str = f"{hit['score']:.5f}"
                print(
                    f"    {idx}. [{_c('36', score_str)}] "
                    f"{_c('1', hit['canonical_name'])} @ {hit['merchant']} "
                    f"({hit['normalized_unit_price']} {hit['currency']}/{hit['normalized_unit']})"
                )
        else:
            _kv("detail", _c("31", search.text))
    else:
        _header("POST", "/v1/evidence/search", None)
        _kv("reason", "GEMINI_API_KEY not configured")

    print()


def main() -> None:
    parser = argparse.ArgumentParser(description="Phase 3A analytics & FastAPI smoke test.")
    parser.add_argument(
        "--base-url",
        default=None,
        help="Optional live Uvicorn base URL (e.g. http://127.0.0.1:8000).",
    )
    args = parser.parse_args()

    if args.base_url:
        with httpx.Client(base_url=args.base_url, timeout=15.0) as client:
            _run_smoke(client)
        return

    os.environ.setdefault(
        "DATABASE_URL",
        "postgresql://market_ops:market_ops_dev@localhost:5432/market_ops",
    )
    app = create_app(load_env_defaults=True)
    with TestClient(app) as client:
        _run_smoke(client)


if __name__ == "__main__":
    main()
