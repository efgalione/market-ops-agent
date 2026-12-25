"""Domain exceptions for deterministic pricing operations."""


class PricingError(Exception):
    """Base exception for deterministic pricing and unit-normalization failures."""


class IncompatibleUnitError(PricingError):
    """Raised when units cannot be converted or compared across dimensions or packs."""


class CurrencyMismatchError(PricingError):
    """Raised when comparing normalized prices with different ISO 4217 currencies."""
