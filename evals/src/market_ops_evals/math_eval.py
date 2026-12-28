"""Deterministic Decimal math and analytics regression evaluator."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import uuid4

from market_ops_ingestion.analytics import (
    BasketItemRequest,
    BasketSplitRequest,
    CadenceQuery,
    CanonicalItemRecord,
    InMemoryAnalyticsRepository,
    ObservationRecord,
    PriceSpikeQuery,
    compute_basket_split,
    detect_replenishment_cadence,
    flag_price_spike,
)
from market_ops_ingestion.pricing import (
    PriceInput,
    Unit,
    normalize_unit_price,
    price_delta,
)

from market_ops_evals.models import EvalResult, GoldenCase
from market_ops_evals.tracing import TraceRecorder


def _evaluate_unit_math(case: GoldenCase, trace_id: str) -> EvalResult:
    """Evaluate a unit_math golden case against market_ops_ingestion.pricing."""
    payload = case.input_payload
    op = payload.get("op")
    try:
        if op == "normalize":
            target_unit_raw = payload.get("target_unit")
            target_unit = Unit(target_unit_raw) if target_unit_raw is not None else None
            price_in = PriceInput(
                total_price=payload["total_price"],
                quantity=payload["quantity"],
                unit=Unit(payload["unit"]),
                currency=payload["currency"],
                pack_size=payload.get("pack_size"),
            )
            normalized = normalize_unit_price(price_in, target_unit=target_unit)
            if case.expected_error_code is not None:
                return EvalResult(
                    case_id=case.id,
                    category=case.category,
                    passed=False,
                    metrics={"accuracy": 0.0},
                    reason=(
                        f"expected error {case.expected_error_code}, got {normalized.unit_price}"
                    ),
                    trace_id=trace_id,
                )
            expected_dec = case.expected_decimal_value()
            matches_price = expected_dec is None or normalized.unit_price == expected_dec
            matches_unit = (
                case.expected_unit is None or normalized.canonical_unit.value == case.expected_unit
            )
            passed = matches_price and matches_unit
            reason = (
                None
                if passed
                else (
                    f"got {normalized.unit_price} {normalized.canonical_unit.value}, "
                    f"expected {expected_dec} {case.expected_unit}"
                )
            )
            return EvalResult(
                case_id=case.id,
                category=case.category,
                passed=passed,
                metrics={"accuracy": 1.0 if passed else 0.0},
                reason=reason,
                trace_id=trace_id,
            )

        if op == "price_delta":
            a = normalize_unit_price(PriceInput(**payload["a"]))
            b = normalize_unit_price(PriceInput(**payload["b"]))
            delta = price_delta(a, b)
            if case.expected_error_code is not None:
                return EvalResult(
                    case_id=case.id,
                    category=case.category,
                    passed=False,
                    metrics={"accuracy": 0.0},
                    reason=f"expected error {case.expected_error_code}, got delta {delta}",
                    trace_id=trace_id,
                )
            expected_dec = case.expected_decimal_value()
            passed = expected_dec is not None and delta == expected_dec
            return EvalResult(
                case_id=case.id,
                category=case.category,
                passed=passed,
                metrics={"accuracy": 1.0 if passed else 0.0},
                reason=None if passed else f"got {delta}, expected {expected_dec}",
                trace_id=trace_id,
            )

        return EvalResult(
            case_id=case.id,
            category=case.category,
            passed=False,
            metrics={"accuracy": 0.0},
            reason=f"unsupported unit_math op: {op!r}",
            trace_id=trace_id,
        )
    except Exception as exc:
        err_name = type(exc).__name__
        if case.expected_error_code == err_name:
            return EvalResult(
                case_id=case.id,
                category=case.category,
                passed=True,
                metrics={"accuracy": 1.0},
                trace_id=trace_id,
            )
        return EvalResult(
            case_id=case.id,
            category=case.category,
            passed=False,
            metrics={"accuracy": 0.0},
            reason=f"unexpected exception {err_name}: {exc}",
            trace_id=trace_id,
        )


def _evaluate_basket_split(payload: dict[str, Any], case: GoldenCase, trace_id: str) -> EvalResult:
    """Evaluate deterministic compute_basket_split."""
    now = datetime(2026, 12, 20, 12, 0, tzinfo=UTC)
    slug_to_id: dict[str, Any] = {}
    slug_to_unit: dict[str, Unit] = {}
    items: list[CanonicalItemRecord] = []
    observations: list[ObservationRecord] = []

    for obs in payload["observations"]:
        slug = obs["slug"]
        obs_unit = Unit(obs["unit"])
        if slug not in slug_to_id:
            item_id = uuid4()
            slug_to_id[slug] = item_id
            slug_to_unit[slug] = obs_unit
            items.append(
                CanonicalItemRecord(
                    id=item_id,
                    canonical_name=slug,
                    category_slug="alimento",
                    default_unit=obs_unit,
                )
            )
        observations.append(
            ObservationRecord(
                id=uuid4(),
                canonical_item_id=slug_to_id[slug],
                merchant=obs["merchant"],
                channel="store",
                observed_at=now,
                currency="USD",
                total_price=obs["unit_price"],
                quantity="1",
                unit=obs_unit,
                source_type="receipt",
            )
        )

    repo = InMemoryAnalyticsRepository(items=items, observations=observations)
    req_items = [
        BasketItemRequest(
            canonical_name=req["slug"],
            quantity=req["quantity"],
            unit=Unit(req["unit"]) if "unit" in req else slug_to_unit[req["slug"]],
        )
        for req in payload["items"]
    ]
    result = compute_basket_split(
        repo,
        BasketSplitRequest(items=req_items, currency="USD", as_of=now),
    )
    expected_dec = case.expected_decimal_value()
    passed = expected_dec is not None and result.total_cost == expected_dec
    baseline = result.single_merchant_baseline
    savings_pct = (
        result.estimated_savings / baseline.total_cost * Decimal("100")
        if baseline is not None and baseline.total_cost > 0
        else None
    )
    if case.expected_min_savings_pct is not None and case.expected_max_savings_pct is not None:
        passed = (
            passed
            and savings_pct is not None
            and Decimal(case.expected_min_savings_pct)
            <= savings_pct
            <= Decimal(case.expected_max_savings_pct)
        )
    return EvalResult(
        case_id=case.id,
        category=case.category,
        passed=passed,
        metrics={
            "accuracy": 1.0 if passed else 0.0,
            **({"savings_pct": float(savings_pct)} if savings_pct is not None else {}),
        },
        reason=(
            None
            if passed
            else (
                f"got total_cost={result.total_cost}, savings_pct={savings_pct}; "
                f"expected total_cost={expected_dec}, savings_pct="
                f"[{case.expected_min_savings_pct}, {case.expected_max_savings_pct}]"
            )
        ),
        trace_id=trace_id,
    )


def _evaluate_pack_comparison(
    payload: dict[str, Any], case: GoldenCase, trace_id: str
) -> EvalResult:
    """Compare pack prices after exact Decimal unit normalization."""
    normalized_packs: dict[str, Decimal] = {}
    normalized_unit = None
    for pack in payload["packs"]:
        values = dict(pack)
        label = values.pop("label")
        result = normalize_unit_price(PriceInput(**values))
        normalized_packs[label] = result.unit_price
        normalized_unit = result.canonical_unit

    cheapest_label = min(normalized_packs, key=normalized_packs.__getitem__)
    cheapest_price = normalized_packs[cheapest_label]
    expected_price = case.expected_decimal_value()
    passed = (
        case.expected_label == cheapest_label
        and expected_price == cheapest_price
        and (case.expected_unit is None or normalized_unit.value == case.expected_unit)
    )
    return EvalResult(
        case_id=case.id,
        category=case.category,
        passed=passed,
        metrics={"accuracy": 1.0 if passed else 0.0},
        reason=(
            None
            if passed
            else (
                f"got cheapest pack {cheapest_label} at {cheapest_price} "
                f"{normalized_unit.value}, expected {case.expected_label} "
                f"at {expected_price} {case.expected_unit}"
            )
        ),
        trace_id=trace_id,
    )


def _evaluate_price_spike(payload: dict[str, Any], case: GoldenCase, trace_id: str) -> EvalResult:
    """Evaluate deterministic flag_price_spike."""
    item_id = uuid4()
    item = CanonicalItemRecord(
        id=item_id,
        canonical_name="eval-item",
        category_slug="alimento",
        default_unit=Unit.KG,
    )
    base_time = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)
    observations = [
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=item_id,
            merchant="FreshMart",
            channel="store",
            observed_at=base_time + timedelta(days=idx * 3),
            currency="USD",
            total_price=price_str,
            quantity="1",
            unit=Unit.KG,
            source_type="receipt",
        )
        for idx, price_str in enumerate(payload["history"])
    ]
    latest_time = base_time + timedelta(days=len(payload["history"]) * 3)
    observations.append(
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=item_id,
            merchant="FreshMart",
            channel="store",
            observed_at=latest_time,
            currency="USD",
            total_price=payload["latest"],
            quantity="1",
            unit=Unit.KG,
            source_type="receipt",
        )
    )
    raw_threshold = Decimal(str(payload.get("threshold_pct", "20.0")))
    threshold = raw_threshold / Decimal("100") if raw_threshold > Decimal("1") else raw_threshold
    repo = InMemoryAnalyticsRepository(items=[item], observations=observations)
    result = flag_price_spike(
        repo,
        PriceSpikeQuery(
            canonical_item_id=item_id,
            spike_threshold_pct=threshold,
            as_of=latest_time,
        ),
    )
    passed = case.expected_bool is not None and result.is_spike is case.expected_bool
    if case.expected_baseline_median is not None:
        passed = (
            passed
            and result.baseline_median == Decimal(case.expected_baseline_median)
            and result.baseline_count >= 3
        )
    return EvalResult(
        case_id=case.id,
        category=case.category,
        passed=passed,
        metrics={"accuracy": 1.0 if passed else 0.0},
        reason=(
            None
            if passed
            else (
                f"got is_spike={result.is_spike}, baseline_median={result.baseline_median}, "
                f"baseline_count={result.baseline_count}; expected "
                f"is_spike={case.expected_bool}, baseline_median={case.expected_baseline_median}"
            )
        ),
        trace_id=trace_id,
    )


def _evaluate_cadence(payload: dict[str, Any], case: GoldenCase, trace_id: str) -> EvalResult:
    """Evaluate deterministic detect_replenishment_cadence."""
    item_id = uuid4()
    item = CanonicalItemRecord(
        id=item_id,
        canonical_name="cadence-item",
        category_slug="alimento",
        default_unit=Unit.UNIT,
    )
    observations = [
        ObservationRecord(
            id=uuid4(),
            canonical_item_id=item_id,
            merchant="FreshMart",
            channel="store",
            observed_at=datetime.fromisoformat(f"{d}T12:00:00+00:00"),
            currency="USD",
            total_price="3.00",
            quantity="1",
            unit=Unit.UNIT,
            source_type="receipt",
        )
        for d in payload["dates"]
    ]
    latest = observations[-1].observed_at
    repo = InMemoryAnalyticsRepository(items=[item], observations=observations)
    result = detect_replenishment_cadence(
        repo,
        CadenceQuery(canonical_item_id=item_id, as_of=latest),
    )
    passed = case.expected_label is not None and result.classification == case.expected_label
    if case.expected_next_expected_date is not None:
        passed = (
            passed
            and result.next_expected_at is not None
            and result.next_expected_at.date() == case.expected_next_expected_date
        )
    return EvalResult(
        case_id=case.id,
        category=case.category,
        passed=passed,
        metrics={"accuracy": 1.0 if passed else 0.0},
        reason=(
            None
            if passed
            else (
                f"got classification={result.classification}, "
                f"next_expected_at={result.next_expected_at}; expected "
                f"classification={case.expected_label}, "
                f"next_expected_date={case.expected_next_expected_date}"
            )
        ),
        trace_id=trace_id,
    )


def evaluate_math_case(case: GoldenCase, tracer: TraceRecorder) -> EvalResult:
    """Evaluate a unit_math or analytics golden case inside a traced span."""
    trace_id = str(uuid4())
    with tracer.start_span(
        trace_id=trace_id,
        service="evals",
        operation=f"math_eval:{case.id}",
        attributes={"category": case.category.value},
    ) as attrs:
        if case.category.value == "unit_math":
            res = _evaluate_unit_math(case, trace_id)
        else:
            op = case.input_payload.get("op")
            if op == "pack_comparison":
                res = _evaluate_pack_comparison(case.input_payload, case, trace_id)
            elif op == "basket_split":
                res = _evaluate_basket_split(case.input_payload, case, trace_id)
            elif op == "price_spike":
                res = _evaluate_price_spike(case.input_payload, case, trace_id)
            elif op == "cadence":
                res = _evaluate_cadence(case.input_payload, case, trace_id)
            else:
                res = EvalResult(
                    case_id=case.id,
                    category=case.category,
                    passed=False,
                    metrics={"accuracy": 0.0},
                    reason=f"unsupported analytics op: {op!r}",
                    trace_id=trace_id,
                )
        attrs["passed"] = res.passed
        return res
