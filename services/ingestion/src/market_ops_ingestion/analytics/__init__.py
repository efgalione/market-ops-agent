"""Phase 3A deterministic analytics engine package."""

from market_ops_ingestion.analytics.engine import (
    compute_basket_split,
    detect_replenishment_cadence,
    flag_price_spike,
    get_price_history,
)
from market_ops_ingestion.analytics.exceptions import (
    AnalyticsError,
    ItemNotFoundError,
    RepositoryUnavailableError,
)
from market_ops_ingestion.analytics.models import (
    BasketItemAllocation,
    BasketItemRequest,
    BasketSplitRequest,
    BasketSplitResult,
    CadenceClassification,
    CadenceQuery,
    CadenceResult,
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
from market_ops_ingestion.analytics.repository import (
    AnalyticsRepositoryProtocol,
    InMemoryAnalyticsRepository,
    PsycopgAnalyticsRepository,
)

__all__ = [
    "AnalyticsError",
    "AnalyticsRepositoryProtocol",
    "BasketItemAllocation",
    "BasketItemRequest",
    "BasketSplitRequest",
    "BasketSplitResult",
    "CadenceClassification",
    "CadenceQuery",
    "CadenceResult",
    "CanonicalItemRecord",
    "InMemoryAnalyticsRepository",
    "ItemNotFoundError",
    "ObservationRecord",
    "PriceHistoryPoint",
    "PriceHistoryQuery",
    "PriceHistoryResult",
    "PriceSpikeQuery",
    "PriceSpikeResult",
    "PsycopgAnalyticsRepository",
    "RepositoryUnavailableError",
    "SingleMerchantBaseline",
    "UncoveredBasketItem",
    "compute_basket_split",
    "detect_replenishment_cadence",
    "flag_price_spike",
    "get_price_history",
]
