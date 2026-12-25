# Phase 2A — RAG Model, Architecture & Ingestion Flow Diagrams

Visual reference for the Phase 2A Haystack ingestion pipeline (`services/ingestion/src/market_ops_ingestion/pipelines/`), its relational + vector data model, protocol-based architecture, and runtime execution flow.

---

## 1. RAG Data & Domain Model

Relational tables (`categories`, `canonical_items`, `price_observations`), vector store documents (`haystack_price_documents`), and the strict Pydantic v2 contracts (`extra="forbid"`, `frozen=True`) that bridge them.

```mermaid
erDiagram
    categories ||--o{ canonical_items : "categorizes"
    canonical_items ||--o{ price_observations : "tracks"
    canonical_items ||--o{ haystack_price_documents : "indexed_for"
    price_observations ||--|| haystack_price_documents : "1_to_1_evidence"

    categories {
        serial id PK
        text slug UK
        text display_name
    }

    canonical_items {
        uuid id PK
        int category_id FK
        text canonical_name UK
        text default_unit
        int expected_cadence_days
    }

    price_observations {
        uuid id PK
        uuid canonical_item_id FK
        text merchant
        text channel
        timestamptz observed_at
        char currency
        numeric total_price
        numeric quantity
        text unit
        text source_type
        timestamptz valid_from
        timestamptz valid_to
    }

    haystack_price_documents {
        text id PK
        text content
        jsonb meta
        vector embedding "768d HNSW cosine"
    }
```

---

## 2. Component Architecture

Protocol-first separation between the deterministic core (`Decimal` pricing), Haystack + `pgvector` RAG pipeline, production Gemini/PostgreSQL adapters, and offline test stubs.

```mermaid
flowchart LR
    subgraph Contracts["Strict Contracts (Pydantic v2, extra='forbid')"]
        Models["ExtractedReceipt · ExtractedLineItem\nResolutionResult · IngestedObservation\nIngestionReport"]
    end

    subgraph Core["Pipeline Orchestration (services/ingestion/pipelines)"]
        Ext["ReceiptExtractor\n(EXTRACTION_PROMPT_V1 + max_retries=2)"]
        Res["CanonicalEntityResolver\n(exact_normalized -> embedding_cosine)"]
        Math["Phase 1B: normalize_unit_price\n(100% Deterministic Decimal)"]
        Pipe["IngestionPipeline\n(ingest_text)"]
    end

    subgraph Ports["Protocols (Offline Testable)"]
        P1["ExtractorLLM"]
        P2["CanonicalCatalogProvider"]
        P3["TextEmbedder"]
        P4["ObservationRepository"]
        P5["DocumentStoreWriter"]
    end

    subgraph Prod["Production Adapters"]
        G1["GeminiExtractorLLM\n(gemini-2.5-flash)"]
        PG1["PostgresCatalogProvider\n(psycopg)"]
        G2["GeminiTextEmbedder\n(gemini-embedding-001, 768d)"]
        PG2["PostgresObservationRepository\n(price_observations)"]
        HV["PgvectorDocumentStore\n(HNSW cosine_similarity)"]
    end

    Pipe --> Ext --> P1 --> G1
    Pipe --> Res --> P2 --> PG1
    Res --> P3 --> G2
    Pipe --> Math
    Pipe --> P4 --> PG2
    Pipe --> P5 --> HV
    Contracts -.-> Pipe
```

---

## 3. End-to-End Ingestion Execution Flow

Step-by-step sequence from untrusted receipt/promo text to validated `price_observations` and HNSW-indexed Haystack `Document`s.

```mermaid
sequenceDiagram
    autonumber
    participant Caller as Caller / CLI / Test
    participant Pipe as IngestionPipeline
    participant Ext as ReceiptExtractor
    participant LLM as ExtractorLLM (gemini-2.5-flash)
    participant Res as CanonicalEntityResolver
    participant Math as normalize_unit_price (Decimal)
    participant DB as ObservationRepository (PostgreSQL)
    participant Emb as TextEmbedder (gemini-embedding-001)
    participant Vec as PgvectorDocumentStore (HNSW)

    Caller->>Pipe: ingest_text(raw_text)
    Pipe->>Ext: extract(raw_text)

    loop attempt 1 .. 1 + max_retries
        Ext->>LLM: generate(EXTRACTION_PROMPT_V1 + untrusted delimiters)
        LLM-->>Ext: raw JSON response
        alt JSON or Pydantic ValidationError
            Ext->>Ext: attach error as validation_feedback
        else valid ExtractedReceipt
            Ext-->>Pipe: ExtractionResult
        end
    end

    loop for each ExtractedLineItem
        Pipe->>Res: resolve(raw_item_name)
        alt exact_normalized match
            Res-->>Pipe: ResolutionResult (MATCHED, 1.0)
        else embedding_cosine >= 0.80
            Res->>Emb: embed_texts([raw_item_name])
            Emb-->>Res: query vector (768d)
            Res-->>Pipe: ResolutionResult (MATCHED, score)
        else below min_similarity
            Res-->>Pipe: ResolutionResult (UNRESOLVED + candidates)
        end
    end

    Pipe->>Math: normalize_unit_price(PriceInput)
    Math-->>Pipe: NormalizedPrice (Decimal ROUND_HALF_UP)

    Pipe->>DB: save_observations(matched_observations)
    DB-->>Pipe: saved UUIDs

    Pipe->>Emb: embed_texts(canonical_doc_texts)
    Emb-->>Pipe: embeddings (768d)

    Pipe->>Vec: write_documents(Documents + meta + embeddings)
    Vec-->>Pipe: indexed count

    Pipe-->>Caller: IngestionReport (ingested, unresolved_items, indexed_document_ids)
```
