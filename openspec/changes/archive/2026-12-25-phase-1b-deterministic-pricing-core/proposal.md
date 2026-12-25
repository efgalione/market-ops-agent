# Phase 1B: Deterministic Unit-Price Normalizer

## Problem Statement
Phase 1A established the PostgreSQL + `pgvector` schema (`price_observations` with `total_price`, `quantity`, `unit` constrained to `{'kg', 'g', 'l', 'ml', 'unit', 'pack'}`, and ISO 4217 `currency`). Before introducing LLM-based receipt extraction or hybrid RAG retrieval in Phase 2, we need a strictly deterministic Python pricing core in `services/ingestion/` that normalizes unit prices (`$/kg`, `$/L`, `$/unit`, `$/pack`) using exact `Decimal` arithmetic. This prevents IEEE-754 floating-point drift and guarantees that the LLM never performs arithmetic or business-rule validation.

## Goals
1. Initialize the Python 3.11+ package in `services/ingestion/` using `uv`, `pydantic` (v2), `pytest`, and `ruff`.
2. Define strict Pydantic domain contracts (`extra="forbid"`) that match Phase 1A SQL constraints (`Unit`, `UnitDimension`, `PriceInput`, `NormalizedPrice`).
3. Implement a pure, deterministic unit-price normalizer and comparison helper using exact `Decimal` arithmetic (`ROUND_HALF_UP` to 4 decimal places) with explicit domain exceptions for invalid inputs, unit-dimension mismatches, missing pack sizes, and currency mismatches.
4. Provide comprehensive pure unit tests (`pytest`) and passing lint/format checks (`ruff`).

## Non-Goals (Out of Scope)
- Database I/O, SQL queries, or repository classes (deferred to Phase 2A/3A).
- Foreign exchange (FX) currency conversion.
- Haystack ingestion pipelines, LLM extraction, or FastAPI REST endpoints (deferred to Phase 2A and Phase 3A).
