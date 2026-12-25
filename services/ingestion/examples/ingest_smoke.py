"""Manual end-to-end smoke runner for Phase 2A ingestion (PostgreSQL + pgvector + Gemini).

Usage (from services/ingestion/):
    set -a && source ../../.env && set +a
    uv run python examples/ingest_smoke.py
    uv run python examples/ingest_smoke.py \
        --fixture tests/fixtures/sample_promo_uy.txt \
        --min-similarity 0.65

After running, confirm the persisted rows in PostgreSQL (psql or DBeaver):
    SELECT po.created_at,
           po.observed_at::date AS receipt_date,
           ci.canonical_name,
           c.slug AS category,
           po.merchant,
           po.currency,
           po.total_price,
           po.quantity,
           po.unit
    FROM price_observations po
    JOIN canonical_items ci ON ci.id = po.canonical_item_id
    JOIN categories c ON c.id = ci.category_id
    ORDER BY po.created_at DESC
    LIMIT 10;

    SELECT id, left(content, 85) AS content, meta
    FROM haystack_price_documents
    LIMIT 10;
"""

import argparse
import os
from pathlib import Path

from market_ops_ingestion.pipelines import (
    CanonicalEntityResolver,
    GeminiExtractorLLM,
    GeminiTextEmbedder,
    IngestionPipeline,
    PostgresCatalogProvider,
    PostgresObservationRepository,
    ReceiptExtractor,
    create_pgvector_document_store,
)

GREEN = "\033[92m"
YELLOW = "\033[93m"
CYAN = "\033[96m"
BOLD = "\033[1m"
RESET = "\033[0m"


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Phase 2A ingestion smoke test.")
    parser.add_argument(
        "--fixture",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "tests/fixtures/sample_receipt_uy.txt",
        help="Path to raw receipt or promo text file.",
    )
    parser.add_argument(
        "--min-similarity",
        type=float,
        default=0.60,
        help="Cosine similarity threshold for CanonicalEntityResolver (default: 0.60).",
    )
    args = parser.parse_args()

    dsn = os.environ["DATABASE_URL"]
    raw_text = args.fixture.read_text(encoding="utf-8")

    embedder = GeminiTextEmbedder()
    pipeline = IngestionPipeline(
        extractor=ReceiptExtractor(GeminiExtractorLLM()),
        resolver=CanonicalEntityResolver(
            PostgresCatalogProvider(dsn),
            embedder,
            min_similarity=args.min_similarity,
        ),
        embedder=embedder,
        repository=PostgresObservationRepository(dsn),
        document_store=create_pgvector_document_store(),
    )

    print(f"{CYAN}{BOLD}=== INPUT ({args.fixture.name}) ==={RESET}")
    print(raw_text.strip())

    report = pipeline.ingest_text(raw_text)

    print(f"\n{CYAN}{BOLD}=== INGESTION REPORT ==={RESET}")
    print(
        f"{CYAN}Model:{RESET} {report.extraction.model_name} | "
        f"{CYAN}Prompt:{RESET} {report.extraction.prompt_version} | "
        f"{CYAN}Attempts:{RESET} {report.extraction.attempts} | "
        f"{CYAN}min_similarity:{RESET} {args.min_similarity}"
    )
    print(
        f"{CYAN}Saved:{RESET} {len(report.ingested)} | "
        f"{CYAN}Unresolved:{RESET} {len(report.unresolved_items)} | "
        f"{CYAN}Indexed docs:{RESET} {len(report.indexed_document_ids)}\n"
    )

    for obs in report.ingested:
        unit_price = (
            f"{obs.normalized_price.unit_price} "
            f"{obs.currency}/{obs.normalized_price.canonical_unit.value}"
        )
        print(
            f"  {GREEN}✔ [MATCHED]{RESET} {BOLD}{obs.canonical_name}{RESET} "
            f"({obs.category_slug}) -> {GREEN}{unit_price}{RESET} @ {obs.merchant}"
        )

    for item in report.unresolved_items:
        cands = ", ".join(f"{c.canonical_name} ({c.similarity:.1%})" for c in item.candidates)
        print(
            f"  {YELLOW}▲ [UNRESOLVED]{RESET} {BOLD}{item.raw_item_name}{RESET} "
            f"-> {YELLOW}{cands}{RESET}"
        )


if __name__ == "__main__":
    main()
