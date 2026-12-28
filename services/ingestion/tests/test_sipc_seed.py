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


def test_persist_sipc_relational_data_and_schema_guards(monkeypatch) -> None:
    from uuid import uuid4

    manifest, mapping_sha256 = load_manifest()
    snapshot = load_snapshot()

    class _FakeCursor:
        def __init__(self, rows: list[tuple[object, ...]]) -> None:
            self._rows = rows
            self._last_sql = ""
            self.executed: list[tuple[str, object]] = []

        def __enter__(self) -> "_FakeCursor":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def execute(self, sql: str, params: object = None) -> None:
            self._last_sql = sql
            self.executed.append((sql, params))

        def fetchall(self) -> list[tuple[object, ...]]:
            if "JOIN categories" not in self._last_sql:
                return [(row[0], row[1]) for row in self._rows]
            return self._rows

    class _FakeConn:
        def __init__(self, rows: list[tuple[object, ...]]) -> None:
            self.cursor_obj = _FakeCursor(rows)
            self.committed = False
            self.sql_executed: list[str] = []

        def __enter__(self) -> "_FakeConn":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def cursor(self) -> _FakeCursor:
            return self.cursor_obj

        def execute(self, sql: str, *, prepare: bool = True) -> None:
            self.sql_executed.append(sql)

        def commit(self) -> None:
            self.committed = True

    canonical_rows = [
        (uuid4(), item.name, item.category, item.unit.value) for item in manifest.canonical_items
    ]
    conn = _FakeConn(canonical_rows)
    monkeypatch.setattr(sipc_seed.psycopg, "connect", lambda dsn: conn)

    counts = sipc_seed.persist_sipc_relational_data(
        snapshot, manifest=manifest, dsn="postgresql://test/db"
    )
    assert counts["store_declarations"] == sum(
        len(article.store_declarations) for article in snapshot.articles
    )
    assert counts["price_events"] == sum(len(article.price_events) for article in snapshot.articles)
    assert conn.committed is True

    embedder = _StubEmbedder()
    store = _RetryingDocumentStore(fail_on_call=None)
    monkeypatch.setattr(sipc_seed, "MAX_EMBEDDING_INPUTS_PER_MINUTE", 10_000)
    report = sipc_seed.import_sipc_snapshot(
        snapshot,
        manifest=manifest,
        mapping_sha256=mapping_sha256,
        dsn="postgresql://test/db",
        embedder=embedder,
        document_store=store,
    )
    assert report["indexed_documents"] == report["document_payloads"]
    assert report["indexed_documents"] > 0

    missing_conn = _FakeConn(canonical_rows[:-1])
    monkeypatch.setattr(sipc_seed.psycopg, "connect", lambda dsn: missing_conn)
    with pytest.raises(ValueError, match="missing from PostgreSQL"):
        sipc_seed.persist_sipc_relational_data(
            snapshot, manifest=manifest, dsn="postgresql://test/db"
        )

    bad_rows = [
        (canonical_rows[0][0], canonical_rows[0][1], "wrong_category", canonical_rows[0][3]),
        *canonical_rows[1:],
    ]
    mismatch_conn = _FakeConn(bad_rows)
    monkeypatch.setattr(sipc_seed.psycopg, "connect", lambda dsn: mismatch_conn)
    with pytest.raises(ValueError, match="canonical item schema differs"):
        sipc_seed.persist_sipc_relational_data(
            snapshot, manifest=manifest, dsn="postgresql://test/db"
        )


def test_apply_phase8_migration_and_capture_to_file(monkeypatch, tmp_path) -> None:
    executed_sql: list[str] = []

    class _MigrationConn:
        def __enter__(self) -> "_MigrationConn":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def execute(self, sql: str, *, prepare: bool = True) -> None:
            assert prepare is False
            executed_sql.append(sql)

        def commit(self) -> None:
            pass

    migration_file = tmp_path / "migration.sql"
    migration_file.write_text("SELECT 1;", encoding="utf-8")
    monkeypatch.setattr(sipc_seed.psycopg, "connect", lambda dsn: _MigrationConn())
    sipc_seed.apply_phase8_migration(dsn="postgresql://test/db", migration_path=migration_file)
    assert executed_sql == ["SELECT 1;"]

    manifest, _ = load_manifest()
    snapshot = load_snapshot()
    monkeypatch.setattr(
        sipc_seed,
        "capture_sipc_snapshot",
        lambda m, *, mapping_sha256: snapshot,
    )
    out_path = tmp_path / "out" / "snapshot.json"
    summary = sipc_seed.capture_to_file(snapshot_path=out_path)
    assert out_path.exists()
    assert summary["articles"] == len(manifest.articles)

    monkeypatch.setattr(sipc_seed, "MAX_SNAPSHOT_BYTES", 10)
    with pytest.raises(ValueError, match="maximum allowed is 10"):
        sipc_seed.capture_to_file(snapshot_path=out_path)


def test_sipc_cli_dispatch(monkeypatch, capsys) -> None:
    monkeypatch.setattr(sipc_seed, "capture_to_file", lambda **kwargs: {"articles": 30})
    monkeypatch.setattr("sys.argv", ["sipc_seed", "capture"])
    sipc_seed._run_cli()
    assert '"articles": 30' in capsys.readouterr().out

    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setattr("sys.argv", ["sipc_seed", "migrate"])
    with pytest.raises(RuntimeError, match="DATABASE_URL must be set"):
        sipc_seed._run_cli()

    monkeypatch.setenv("DATABASE_URL", "postgresql://test/db")
    monkeypatch.setattr(sipc_seed, "apply_phase8_migration", lambda **kwargs: None)
    sipc_seed._run_cli()
    assert "Phase 8 database migration applied." in capsys.readouterr().out

    monkeypatch.setattr(
        sipc_seed,
        "import_sipc_snapshot",
        lambda *args, **kwargs: {"indexed_documents": 10},
    )
    monkeypatch.setattr("sys.argv", ["sipc_seed", "import"])
    sipc_seed._run_cli()
    assert '"indexed_documents": 10' in capsys.readouterr().out


def test_fetch_json_and_ckan_rows_pagination_and_guards(monkeypatch) -> None:
    class _FakeResponse:
        def __init__(self, text: str) -> None:
            self.text = text

        def raise_for_status(self) -> None:
            pass

    class _FakeClient:
        def __init__(self, payloads: list[str]) -> None:
            self._payloads = iter(payloads)

        def get(self, url: str, params: dict[str, object] | None = None) -> _FakeResponse:
            return _FakeResponse(next(self._payloads))

    with pytest.raises(ValueError, match="expected a JSON object"):
        sipc_seed._fetch_json(_FakeClient(["[1, 2]"]), "https://example.test/list")

    monkeypatch.setattr(sipc_seed, "REFERENCE_PAGE_SIZE", 1)
    client = _FakeClient(
        [
            '{"result": {"total": 2, "records": [{"id": 1}]}}',
            '{"result": {"total": 2, "records": [{"id": 2}]}}',
        ]
    )
    rows = sipc_seed._fetch_ckan_rows(client, "res-1")
    assert rows == [{"id": 1}, {"id": 2}]

    with pytest.raises(ValueError, match="returned no result"):
        sipc_seed._fetch_ckan_rows(_FakeClient(['{"result": null}']), "res-1")

    with pytest.raises(ValueError, match="reference schema changed"):
        sipc_seed._fetch_ckan_rows(
            _FakeClient(['{"result": {"total": "bad", "records": []}}']), "res-1"
        )

    with pytest.raises(ValueError, match="exceeds the"):
        sipc_seed._fetch_ckan_rows(
            _FakeClient(['{"result": {"total": 999999, "records": []}}']), "res-1"
        )

    with pytest.raises(ValueError, match="empty page"):
        sipc_seed._fetch_ckan_rows(
            _FakeClient(['{"result": {"total": 2, "records": []}}']), "res-1"
        )

    with pytest.raises(ValueError, match="not objects"):
        sipc_seed._fetch_ckan_rows(
            _FakeClient(['{"result": {"total": 1, "records": ["bad"]}}']), "res-1"
        )
