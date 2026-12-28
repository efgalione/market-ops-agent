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
    index_sipc_documents,
    load_manifest,
    load_snapshot,
)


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
    def __init__(self) -> None:
        self.calls = 0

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
