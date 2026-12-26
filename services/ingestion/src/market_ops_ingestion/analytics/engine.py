"""Deterministic Decimal analytics engine for price history, basket split, and spikes."""

from datetime import UTC, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from itertools import combinations

from market_ops_ingestion.analytics.exceptions import ItemNotFoundError
from market_ops_ingestion.analytics.models import (
    BasketItemAllocation,
    BasketSplitRequest,
    BasketSplitResult,
    CanonicalItemRecord,
    ObservationRecord,
    PriceHistoryPoint,
    PriceHistoryQuery,
    PriceHistoryResult,
    PriceSpikeQuery,
    PriceSpikeResult,
    SingleMerchantBaseline,
    UncoveredBasketItem,
)
from market_ops_ingestion.analytics.repository import AnalyticsRepositoryProtocol
from market_ops_ingestion.pricing.exceptions import CurrencyMismatchError
from market_ops_ingestion.pricing.models import PriceInput, Unit
from market_ops_ingestion.pricing.normalizer import PRICE_QUANTUM, normalize_unit_price

MONEY_QUANTUM = Decimal("0.01")


def _resolve_utc(value: datetime | None) -> datetime:
    """Normalize a datetime to UTC, defaulting to current UTC time."""
    if value is None:
        return datetime.now(UTC)
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _decimal_median(values: list[Decimal]) -> Decimal:
    """Compute exact Decimal median of a non-empty list of Decimals."""
    ordered = sorted(values)
    n = len(ordered)
    mid = n // 2
    if n % 2 == 1:
        return ordered[mid].quantize(PRICE_QUANTUM, rounding=ROUND_HALF_UP)
    return ((ordered[mid - 1] + ordered[mid]) / Decimal("2")).quantize(
        PRICE_QUANTUM,
        rounding=ROUND_HALF_UP,
    )


def _is_valid_at(obs: ObservationRecord, as_of: datetime) -> bool:
    """Return True when an observation's validity window includes as_of."""
    if obs.valid_from is not None and obs.valid_from > as_of:
        return False
    if obs.valid_to is not None and obs.valid_to < as_of:
        return False
    return True


def _resolve_item(
    repo: AnalyticsRepositoryProtocol,
    *,
    canonical_item_id=None,
    canonical_name: str | None = None,
) -> CanonicalItemRecord:
    """Fetch a canonical item or raise ItemNotFoundError."""
    item = repo.get_canonical_item(
        canonical_item_id=canonical_item_id,
        canonical_name=canonical_name,
    )
    if item is None:
        ident = str(canonical_item_id) if canonical_item_id is not None else repr(canonical_name)
        raise ItemNotFoundError(f"canonical item not found: {ident}")
    return item


def _normalize_observation(obs: ObservationRecord, target_unit: Unit) -> Decimal:
    """Normalize a repository observation to target_unit using Phase 1B Decimal math."""
    normalized = normalize_unit_price(
        PriceInput(
            total_price=obs.total_price,
            quantity=obs.quantity,
            unit=obs.unit,
            currency=obs.currency,
        ),
        target_unit=target_unit,
    )
    return normalized.unit_price


def get_price_history(
    repo: AnalyticsRepositoryProtocol,
    query: PriceHistoryQuery,
) -> PriceHistoryResult:
    """Compute chronological normalized unit-price history and summary stats."""
    item = _resolve_item(
        repo,
        canonical_item_id=query.canonical_item_id,
        canonical_name=query.canonical_name,
    )
    as_of = _resolve_utc(query.as_of)
    since = as_of - timedelta(days=query.lookback_days)
    observations = repo.list_price_observations(
        canonical_item_id=item.id,
        since=since,
        until=as_of,
        merchant=query.merchant,
        currency=query.currency,
    )

    if not observations:
        return PriceHistoryResult(
            canonical_item_id=item.id,
            canonical_name=item.canonical_name,
            canonical_unit=item.default_unit,
            currency=query.currency,
            observation_count=0,
            min_unit_price=None,
            max_unit_price=None,
            median_unit_price=None,
            latest_unit_price=None,
            points=(),
        )

    currencies = {obs.currency for obs in observations}
    if len(currencies) > 1:
        raise CurrencyMismatchError(
            f"multiple currencies found for {item.canonical_name}: {sorted(currencies)}"
        )
    resolved_currency = next(iter(currencies))

    ordered = sorted(observations, key=lambda row: (row.observed_at, str(row.id)))
    if len(ordered) > query.limit:
        ordered = ordered[-query.limit :]

    points: list[PriceHistoryPoint] = []
    unit_prices: list[Decimal] = []
    for obs in ordered:
        unit_price = _normalize_observation(obs, item.default_unit)
        unit_prices.append(unit_price)
        points.append(
            PriceHistoryPoint(
                observation_id=obs.id,
                merchant=obs.merchant,
                channel=obs.channel,
                observed_at=obs.observed_at,
                currency=obs.currency,
                unit_price=unit_price,
                canonical_unit=item.default_unit,
                total_price=obs.total_price,
                quantity=obs.quantity,
                unit=obs.unit,
                source_type=obs.source_type,
            )
        )

    return PriceHistoryResult(
        canonical_item_id=item.id,
        canonical_name=item.canonical_name,
        canonical_unit=item.default_unit,
        currency=resolved_currency,
        observation_count=len(points),
        min_unit_price=min(unit_prices),
        max_unit_price=max(unit_prices),
        median_unit_price=_decimal_median(unit_prices),
        latest_unit_price=unit_prices[-1],
        points=tuple(points),
    )


def _select_cheapest_assignments(
    item_options: list[dict[str, BasketItemAllocation]],
    max_merchants: int,
) -> dict[int, BasketItemAllocation]:
    """Assign each covered item to a merchant, respecting max_merchants deterministically."""
    # Start with unconstrained cheapest merchant per item.
    assignments: dict[int, BasketItemAllocation] = {}
    for idx, options in enumerate(item_options):
        best_merchant = min(
            options.keys(),
            key=lambda m: (options[m].estimated_cost, m),
        )
        assignments[idx] = options[best_merchant]

    used_merchants = {alloc.merchant for alloc in assignments.values()}
    if len(used_merchants) <= max_merchants:
        return assignments

    # Greedily remove the merchant causing the smallest total-cost increase when possible.
    active_merchants = set(used_merchants)
    while len(active_merchants) > max_merchants:
        best_candidate: tuple[Decimal, str, dict[int, BasketItemAllocation]] | None = None
        for drop_merchant in sorted(active_merchants):
            remaining = active_merchants - {drop_merchant}
            trial: dict[int, BasketItemAllocation] = {}
            feasible = True
            for idx, options in enumerate(item_options):
                allowed = [m for m in options if m in remaining]
                if not allowed:
                    feasible = False
                    break
                chosen = min(allowed, key=lambda m: (options[m].estimated_cost, m))
                trial[idx] = options[chosen]
            if not feasible:
                continue
            trial_cost = sum((a.estimated_cost for a in trial.values()), Decimal("0"))
            if best_candidate is None or (trial_cost, drop_merchant) < (
                best_candidate[0],
                best_candidate[1],
            ):
                best_candidate = (trial_cost, drop_merchant, trial)

        if best_candidate is not None:
            active_merchants.remove(best_candidate[1])
            assignments = best_candidate[2]
            continue

        # Fallback: evaluate subsets of size <= max_merchants covering all items.
        all_merchants = sorted({m for opts in item_options for m in opts})
        best_subset_cost: Decimal | None = None
        best_subset_assignments: dict[int, BasketItemAllocation] | None = None
        for size in range(max_merchants, 0, -1):
            for subset in combinations(all_merchants, size):
                subset_set = set(subset)
                trial = {}
                feasible = True
                for idx, options in enumerate(item_options):
                    allowed = [m for m in options if m in subset_set]
                    if not allowed:
                        feasible = False
                        break
                    chosen = min(allowed, key=lambda m: (options[m].estimated_cost, m))
                    trial[idx] = options[chosen]
                if not feasible:
                    continue
                cost = sum((a.estimated_cost for a in trial.values()), Decimal("0"))
                if best_subset_cost is None or cost < best_subset_cost:
                    best_subset_cost = cost
                    best_subset_assignments = trial
            if best_subset_assignments is not None:
                return best_subset_assignments
        break

    return assignments


def compute_basket_split(
    repo: AnalyticsRepositoryProtocol,
    request: BasketSplitRequest,
) -> BasketSplitResult:
    """Deterministically split a shopping basket across merchants to minimize total cost."""
    as_of = _resolve_utc(request.as_of)
    since = as_of - timedelta(days=request.lookback_days)

    item_options: list[dict[str, BasketItemAllocation]] = []
    uncovered: list[UncoveredBasketItem] = []

    for req_item in request.items:
        catalog_item = repo.get_canonical_item(
            canonical_item_id=req_item.canonical_item_id,
            canonical_name=req_item.canonical_name,
        )
        if catalog_item is None:
            uncovered.append(
                UncoveredBasketItem(
                    canonical_item_id=req_item.canonical_item_id,
                    canonical_name=req_item.canonical_name,
                    requested_quantity=req_item.quantity,
                    requested_unit=req_item.unit,
                    reason="canonical item not found in catalog",
                )
            )
            continue

        observations = repo.list_price_observations(
            canonical_item_id=catalog_item.id,
            since=since,
            until=as_of,
            currency=request.currency,
        )
        valid_obs = [obs for obs in observations if _is_valid_at(obs, as_of)]
        if not valid_obs:
            uncovered.append(
                UncoveredBasketItem(
                    canonical_item_id=catalog_item.id,
                    canonical_name=catalog_item.canonical_name,
                    requested_quantity=req_item.quantity,
                    requested_unit=req_item.unit,
                    reason="no valid price observations in lookback window",
                )
            )
            continue

        # Latest observation per merchant.
        latest_by_merchant: dict[str, ObservationRecord] = {}
        for obs in valid_obs:
            prev = latest_by_merchant.get(obs.merchant)
            if prev is None or (obs.observed_at, str(obs.id)) > (prev.observed_at, str(prev.id)):
                latest_by_merchant[obs.merchant] = obs

        merchant_allocs: dict[str, BasketItemAllocation] = {}
        for merchant, obs in latest_by_merchant.items():
            unit_price = _normalize_observation(obs, req_item.unit)
            est_cost = (unit_price * req_item.quantity).quantize(
                MONEY_QUANTUM,
                rounding=ROUND_HALF_UP,
            )
            merchant_allocs[merchant] = BasketItemAllocation(
                canonical_item_id=catalog_item.id,
                canonical_name=catalog_item.canonical_name,
                merchant=merchant,
                requested_quantity=req_item.quantity,
                requested_unit=req_item.unit,
                unit_price=unit_price,
                estimated_cost=est_cost,
                observed_at=obs.observed_at,
            )
        item_options.append(merchant_allocs)

    if not item_options:
        return BasketSplitResult(
            currency=request.currency,
            allocations=(),
            uncovered_items=tuple(uncovered),
            merchants_used=(),
            total_cost=Decimal("0.00"),
            single_merchant_baseline=None,
            estimated_savings=Decimal("0.00"),
        )

    assignments = _select_cheapest_assignments(item_options, request.max_merchants)
    allocations = tuple(assignments[idx] for idx in range(len(item_options)))
    total_cost = sum((a.estimated_cost for a in allocations), Decimal("0.00")).quantize(
        MONEY_QUANTUM,
        rounding=ROUND_HALF_UP,
    )
    merchants_used = tuple(sorted({a.merchant for a in allocations}))

    # Compute cheapest single-merchant baseline across all covered items.
    common_merchants = set.intersection(*(set(opts.keys()) for opts in item_options))
    baseline: SingleMerchantBaseline | None = None
    if common_merchants:
        best_m = min(
            sorted(common_merchants),
            key=lambda m: (
                sum((opts[m].estimated_cost for opts in item_options), Decimal("0.00")),
                m,
            ),
        )
        baseline_cost = sum(
            (opts[best_m].estimated_cost for opts in item_options),
            Decimal("0.00"),
        ).quantize(MONEY_QUANTUM, rounding=ROUND_HALF_UP)
        baseline = SingleMerchantBaseline(merchant=best_m, total_cost=baseline_cost)

    savings = (
        max(Decimal("0.00"), baseline.total_cost - total_cost).quantize(
            MONEY_QUANTUM,
            rounding=ROUND_HALF_UP,
        )
        if baseline is not None
        else Decimal("0.00")
    )

    return BasketSplitResult(
        currency=request.currency,
        allocations=allocations,
        uncovered_items=tuple(uncovered),
        merchants_used=merchants_used,
        total_cost=total_cost,
        single_merchant_baseline=baseline,
        estimated_savings=savings,
    )


def flag_price_spike(
    repo: AnalyticsRepositoryProtocol,
    query: PriceSpikeQuery,
) -> PriceSpikeResult:
    """Detect whether the latest normalized unit price is an anomaly vs. rolling median."""
    item = _resolve_item(
        repo,
        canonical_item_id=query.canonical_item_id,
        canonical_name=query.canonical_name,
    )
    as_of = _resolve_utc(query.as_of)
    since = as_of - timedelta(days=query.lookback_days)
    observations = repo.list_price_observations(
        canonical_item_id=item.id,
        since=since,
        until=as_of,
        merchant=query.merchant,
        currency=query.currency,
    )

    if not observations:
        return PriceSpikeResult(
            canonical_item_id=item.id,
            canonical_name=item.canonical_name,
            canonical_unit=item.default_unit,
            currency=query.currency,
            status="insufficient_data",
            is_spike=False,
            latest_unit_price=None,
            latest_observed_at=None,
            latest_merchant=None,
            baseline_median=None,
            baseline_count=0,
            delta_pct=None,
            threshold_pct=query.spike_threshold_pct,
            reason="no price observations found in lookback window",
        )

    currencies = {obs.currency for obs in observations}
    if len(currencies) > 1:
        raise CurrencyMismatchError(
            f"multiple currencies found for {item.canonical_name}: {sorted(currencies)}"
        )
    resolved_currency = next(iter(currencies))

    ordered = sorted(observations, key=lambda row: (row.observed_at, str(row.id)))
    latest = ordered[-1]
    latest_price = _normalize_observation(latest, item.default_unit)
    prior_obs = [obs for obs in ordered[:-1] if obs.observed_at < latest.observed_at]

    if len(prior_obs) < query.min_baseline_points:
        return PriceSpikeResult(
            canonical_item_id=item.id,
            canonical_name=item.canonical_name,
            canonical_unit=item.default_unit,
            currency=resolved_currency,
            status="insufficient_data",
            is_spike=False,
            latest_unit_price=latest_price,
            latest_observed_at=latest.observed_at,
            latest_merchant=latest.merchant,
            baseline_median=None,
            baseline_count=len(prior_obs),
            delta_pct=None,
            threshold_pct=query.spike_threshold_pct,
            reason=(
                f"insufficient baseline points ({len(prior_obs)} < {query.min_baseline_points})"
            ),
        )

    baseline_prices = [_normalize_observation(obs, item.default_unit) for obs in prior_obs]
    baseline_median = _decimal_median(baseline_prices)
    delta_pct = ((latest_price - baseline_median) / baseline_median).quantize(
        PRICE_QUANTUM,
        rounding=ROUND_HALF_UP,
    )
    is_spike = delta_pct >= query.spike_threshold_pct
    status = "spike" if is_spike else "ok"
    reason = (
        f"latest unit price {latest_price} is {delta_pct:.4f} above baseline median "
        f"{baseline_median} (threshold {query.spike_threshold_pct})"
        if is_spike
        else f"latest unit price {latest_price} is within normal range of median {baseline_median}"
    )

    return PriceSpikeResult(
        canonical_item_id=item.id,
        canonical_name=item.canonical_name,
        canonical_unit=item.default_unit,
        currency=resolved_currency,
        status=status,
        is_spike=is_spike,
        latest_unit_price=latest_price,
        latest_observed_at=latest.observed_at,
        latest_merchant=latest.merchant,
        baseline_median=baseline_median,
        baseline_count=len(prior_obs),
        delta_pct=delta_pct,
        threshold_pct=query.spike_threshold_pct,
        reason=reason,
    )
