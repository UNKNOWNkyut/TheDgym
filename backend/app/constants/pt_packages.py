"""
Official Personal Training (PT) Package Catalog for The DGym Rosario, Batangas.
Server-authoritative source of truth for Xendit PT checkout pricing (mirrored in frontend/src/constants/coaches.ts).
"""
from dataclasses import dataclass
from decimal import Decimal
from typing import Optional


@dataclass(frozen=True)
class PTPackageSpec:
    id: str
    name: str
    sessions_count: int
    duration_minutes: int
    price_php: Decimal
    coaches_label: str


OFFICIAL_PT_PACKAGES: tuple[PTPackageSpec, ...] = (
    PTPackageSpec(
        id="muscle-gain-12",
        name="12 Sessions — Muscle Gain",
        sessions_count=12,
        duration_minutes=60,
        price_php=Decimal("8000.00"),
        coaches_label="Coach Ivan • Coach Marta",
    ),
    PTPackageSpec(
        id="boxing-12-90m",
        name="12 Sessions — Boxing (1.5 HR)",
        sessions_count=12,
        duration_minutes=90,
        price_php=Decimal("8000.00"),
        coaches_label="Coach Kresler",
    ),
    PTPackageSpec(
        id="cardio-boxing-12",
        name="12 Sessions — Cardio Boxing",
        sessions_count=12,
        duration_minutes=60,
        price_php=Decimal("4000.00"),
        coaches_label="Coach Kresler",
    ),
)

_PT_PACKAGE_BY_ID: dict[str, PTPackageSpec] = {
    pkg.id.lower(): pkg for pkg in OFFICIAL_PT_PACKAGES
}


def get_pt_package(package_id: Optional[str]) -> Optional[PTPackageSpec]:
    """Resolve an official PT package by slug/ID (case-insensitive)."""
    if not package_id or not package_id.strip():
        return None
    return _PT_PACKAGE_BY_ID.get(package_id.strip().lower())
