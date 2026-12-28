from collections import Counter
from datetime import date
from uuid import NAMESPACE_URL, uuid5

import pytest
from haystack import Document
from haystack.document_stores.types import DuplicatePolicy

import market_ops_ingestion.sipc_seed as sipc_seed
from market_ops_ingestion.sipc_seed import (
    DocumentPayload,
    _select_store_declarations,
    _target_chain_lookup,
    build_sipc_document_payloads,
    capture_sipc_snapshot,
    index_sipc_documents,
    load_manifest,
    load_snapshot,
)


@pytest.mark.parametrize(
    ("event_article_id", "expected_error"),
    [("string_id", None), (None, "articleId must be a positive integer")],
)
def test_capture_validates_price_event_article_ids(
    monkeypatch,
    event_article_id: object,
    expected_error: str | None,
) -> None:
    manifest, _ = load_manifest()
    mapping = manifest.articles[0]
    item = next(item for item in manifest.canonical_items if item.name == mapping.canonical_name)
    manifest = manifest.model_copy(update={"articles": [mapping]})
    api_day = "2026-12-27"
    store_id = 987654
    chain_alias = next(iter(manifest.target_chains.values()))[0]
    raw_event_article_id = (
        str(mapping.article_id) if event_article_id == "string_id" else event_article_id
    )

    def fake_fetch_json(client, url: str, *, params=None):
        if url.endswith("/precios/articles"):
            return {"day": api_day, "articles": [{"articleId": mapping.article_id}]}
        if url.endswith("/precios/changes"):
            return {
                "changes": [
                    {
                        "articleId": raw_event_article_id,
                        "storeId": store_id,
                        "day": api_day,
                        "observedAt": f"{api_day}T12:00:00Z",
                        "from": "10",
                        "to": "12",
                        "changePct": "20",
                        "key": "event-1",
                    }
                ]
            }
        if f"/precios/article/{mapping.article_id}" in url:
            return {
                "article": {
                    "id": mapping.article_id,
                    "name": "Test product",
                    "group": "Test group",
                    "unit": item.unit.value,
                    "qty": "1",
                },
                "rows": [
                    {
                        "storeId": store_id,
                        "sourceDay": api_day,
                        "price": "12",
                        "freshness": "fresh",
                        "verdict": "ok",
                    }
                ],
                "series": [],
            }
        raise AssertionError(f"Unexpected SIPC URL: {url}")

    def fake_fetch_ckan_rows(client, resource_id: str):
        if resource_id == sipc_seed.CKAN_PRODUCTS_RESOURCE_ID:
            return [{"id.producto": str(mapping.article_id), "producto": "Test product"}]
        if resource_id == sipc_seed.CKAN_ESTABLISHMENTS_RESOURCE_ID:
            return [
                {
                    "id.establecimientos": store_id,
                    "cadena": chain_alias,
                    "nombre.sucursal": "Test store",
                }
            ]
        raise AssertionError(f"Unexpected CKAN resource: {resource_id}")

    monkeypatch.setattr(sipc_seed, "_fetch_json", fake_fetch_json)
    monkeypatch.setattr(sipc_seed, "_fetch_ckan_rows", fake_fetch_ckan_rows)

    if expected_error is not None:
        with pytest.raises(ValueError, match=expected_error):
            capture_sipc_snapshot(manifest, mapping_sha256="a" * 64, client=object())
        return

    snapshot = capture_sipc_snapshot(manifest, mapping_sha256="a" * 64, client=object())
    assert len(snapshot.articles[0].price_events) == 1


def test_store_selection_is_ranked_and_capped_per_article_chain() -> None:
    manifest, _ = load_manifest()
    chain_lookup = _target_chain_lookup(manifest)
    rows = [
        {
            "storeId": 101,
            "sourceDay": "2026-12-27",
            "price": 90,
            "freshness": "stale",
            "verdict": "ok",
        },
        {
            "storeId": 102,
            "sourceDay": "2026-12-26",
            "price": 100,
            "freshness": "fresh",
            "verdict": "ok",
        },
        {
            "storeId": 103,
            "sourceDay": "2026-12-26",
            "price": 110,
            "freshness": "fresh",
            "verdict": "ok",
        },
        {
            "storeId": 104,
            "sourceDay": "2026-09-01",
            "price": 1,
            "freshness": "fresh",
            "verdict": "ok",
        },
    ]
    store_refs = {
        101: {"cadena": "Disco"},
        102: {"cadena": "Disco"},
        103: {"cadena": "Disco"},
        104: {"cadena": "Ta - Ta"},
    }

    selected = _select_store_declarations(
        rows=rows,
        store_refs=store_refs,
        chain_lookup=chain_lookup,
        cutoff_date=date(2026, 10, 29),
        api_day=date(2026, 12, 27),
    )

    assert [(chain, row["storeId"]) for chain, row, _ in selected] == [("Disco", 102)]


def test_committed_snapshot_builds_separate_provenance_documents() -> None:
    manifest, _ = load_manifest()
    snapshot = load_snapshot()
    canonical_ids = {
        item.name: uuid5(NAMESPACE_URL, item.name) for item in manifest.canonical_items
    }

    payloads, excluded = build_sipc_document_payloads(
        snapshot,
        canonical_ids=canonical_ids,
        manifest=manifest,
    )

    counts = Counter(payload.meta["evidence_type"] for payload in payloads)
    assert counts == {
        "store_declaration": 278,
        "price_change_event": 257,
        "national_aggregate": 50,
    }
    assert excluded == 0
    assert len({payload.id for payload in payloads}) == len(payloads)
    assert all(payload.meta["source_record_id"] for payload in payloads)
    assert all(payload.meta["source_url"] for payload in payloads)
    assert all(
        payload.meta["source_store_id"] is None
        for payload in payloads
        if payload.meta["evidence_type"] == "national_aggregate"
    )
    assert all(
        payload.meta["is_current_offer"] is False
        for payload in payloads
        if payload.meta["evidence_type"] != "store_declaration"
    )


def test_unqualified_store_declarations_are_not_indexed_as_offers() -> None:
    manifest, _ = load_manifest()
    snapshot = load_snapshot()
    canonical_ids = {
        item.name: uuid5(NAMESPACE_URL, item.name) for item in manifest.canonical_items
    }
    first_article = snapshot.articles[0]
    stale_row = first_article.store_declarations[0].model_copy(update={"freshness": "stale"})
    updated_article = first_article.model_copy(
        update={"store_declarations": [stale_row, *first_article.store_declarations[1:]]}
    )
    updated_snapshot = snapshot.model_copy(
        update={"articles": [updated_article, *snapshot.articles[1:]]}
    )

    payloads, excluded = build_sipc_document_payloads(
        updated_snapshot,
        canonical_ids=canonical_ids,
        manifest=manifest,
    )

    stale_doc_id = str(uuid5(NAMESPACE_URL, f"sipc:{stale_row.source_record_id}"))
    assert excluded == 1
    assert stale_doc_id not in {payload.id for payload in payloads}


class _StubEmbedder:
    def __init__(self, model_name: str = "stub-embedding-model") -> None:
        self.calls = 0
        self.model_name = model_name

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        self.calls += 1
        return [[0.25] * 768 for _ in texts]


class _RetryingDocumentStore:
    def __init__(self, *, fail_on_call: int | None = 2) -> None:
        self.calls = 0
        self.documents: dict[str, Document] = {}
        self.fail_on_call = fail_on_call

    def filter_documents(self, filters: dict[str, object] | None = None) -> list[Document]:
        if filters is None:
            return list(self.documents.values())
        assert filters["field"] == "id"
        assert filters["operator"] == "in"
        ids = filters["value"]
        assert isinstance(ids, list)
        return [self.documents[document_id] for document_id in ids if document_id in self.documents]

    def write_documents(
        self,
        documents: list[Document],
        policy: DuplicatePolicy = DuplicatePolicy.NONE,
    ) -> int:
        assert policy is DuplicatePolicy.OVERWRITE
        self.calls += 1
        if self.calls == self.fail_on_call:
            raise RuntimeError("simulated partial vector-store interruption")
        self.documents.update({document.id: document for document in documents})
        return len(documents)


def test_reindexing_recovers_from_partial_vector_write_without_duplicates() -> None:
    payloads = [
        DocumentPayload(id=f"doc-{index}", content=f"source {index}", meta={}) for index in range(3)
    ]
    embedder = _StubEmbedder()
    document_store = _RetryingDocumentStore()

    with pytest.raises(RuntimeError, match="partial vector-store interruption"):
        index_sipc_documents(
            payloads,
            embedder=embedder,
            document_store=document_store,
            batch_size=2,
        )

    index_sipc_documents(
        payloads,
        embedder=embedder,
        document_store=document_store,
        batch_size=2,
    )

    assert set(document_store.documents) == {"doc-0", "doc-1", "doc-2"}
    assert len(document_store.documents) == 3
    assert embedder.calls == 3

    index_sipc_documents(
        payloads,
        embedder=embedder,
        document_store=document_store,
        batch_size=2,
    )
    assert embedder.calls == 3


def test_reindexing_reembeds_documents_when_embedding_model_changes() -> None:
    payload = DocumentPayload(id="model-versioned", content="source text", meta={})
    document_store = _RetryingDocumentStore(fail_on_call=None)
    first_embedder = _StubEmbedder("model-a")
    second_embedder = _StubEmbedder("model-b")

    index_sipc_documents(
        [payload],
        embedder=first_embedder,
        document_store=document_store,
    )
    index_sipc_documents(
        [payload],
        embedder=second_embedder,
        document_store=document_store,
    )

    assert first_embedder.calls == 1
    assert second_embedder.calls == 1
    assert document_store.documents[payload.id].meta == {
        "embedding_model": "model-b",
        "embedding_dimension": 768,
    }


def test_embedding_batches_respect_the_per_minute_input_budget(monkeypatch) -> None:
    clock = [0.0]
    sleep_durations: list[float] = []
    call_times: list[float] = []

    def sleep(duration: float) -> None:
        sleep_durations.append(duration)
        clock[0] += duration

    class _TimedEmbedder(_StubEmbedder):
        def embed_texts(self, texts: list[str]) -> list[list[float]]:
            call_times.append(clock[0])
            return super().embed_texts(texts)

    monkeypatch.setattr(sipc_seed, "MAX_EMBEDDING_INPUTS_PER_MINUTE", 3)
    monkeypatch.setattr(sipc_seed.clock_time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(sipc_seed.clock_time, "sleep", sleep)
    payloads = [
        DocumentPayload(id=f"paced-{index}", content=f"source {index}", meta={})
        for index in range(5)
    ]

    index_sipc_documents(
        payloads,
        embedder=_TimedEmbedder(),
        document_store=_RetryingDocumentStore(fail_on_call=None),
        batch_size=2,
    )

    assert call_times == [0.0, 60.0, 60.0]
    assert sleep_durations == [60.0]
