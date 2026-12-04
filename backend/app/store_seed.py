"""Seed 6 sample store products for layout preview."""

from urllib.parse import quote
from sqlalchemy.orm import Session

from app.models import Product


def _svg_placeholder(title: str, bg: str = "#0F766E") -> str:
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240">'
        f'<rect width="400" height="240" fill="{bg}"/>'
        f'<text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" '
        f'fill="#FFFFFF" font-family="Arial, sans-serif" font-size="22" font-weight="bold">{title}</text>'
        f"</svg>"
    )
    return f"data:image/svg+xml;utf8,{quote(svg)}"


SAMPLE_PRODUCTS = [
    {
        "name": "Semi-Fowler Home Care Bed",
        "short_description": "Adjustable backrest hospital bed for comfortable recovery at home.",
        "price_inr": 18500,
        "category": "Beds",
        "image_url": _svg_placeholder("Home Care Bed", "#0F766E"),
        "buy_link": "#",
        "seller_name": "MedEquip India (Sample)",
    },
    {
        "name": "Commode & Shower Chair",
        "short_description": "Non-slip aluminum bedside commode and bath chair with armrests.",
        "price_inr": 3200,
        "category": "Chairs",
        "image_url": _svg_placeholder("Care Chair", "#1D4ED8"),
        "buy_link": "#",
        "seller_name": "CarePlus Store (Sample)",
    },
    {
        "name": "High-Protein Recovery Shake (400g)",
        "short_description": "Balanced daily nutrition supplement for post-surgery recovery.",
        "price_inr": 690,
        "category": "Nutrition",
        "image_url": _svg_placeholder("Recovery Nutrition", "#B45309"),
        "buy_link": "#",
        "seller_name": "NutriHealth (Sample)",
    },
    {
        "name": "Foldable Lightweight Walker",
        "short_description": "Height-adjustable aluminum walker with soft hand grips.",
        "price_inr": 1850,
        "category": "Mobility",
        "image_url": _svg_placeholder("Foldable Walker", "#047857"),
        "buy_link": "#",
        "seller_name": "MobilityAid (Sample)",
    },
    {
        "name": "Digital BP & Pulse Monitor",
        "short_description": "Automatic upper-arm blood pressure and pulse monitor with large screen.",
        "price_inr": 2100,
        "category": "Monitoring",
        "image_url": _svg_placeholder("BP Monitor", "#4338CA"),
        "buy_link": "#",
        "seller_name": "HealthTech India (Sample)",
    },
    {
        "name": "Anti-Bedsores Air Mattress",
        "short_description": "Alternating pressure air mattress with quiet pump for bedridden care.",
        "price_inr": 2650,
        "category": "Beds",
        "image_url": _svg_placeholder("Air Mattress", "#0E7490"),
        "buy_link": "#",
        "seller_name": "MedEquip India (Sample)",
    },
]


def seed_store_products(db: Session) -> None:
    """Seed 6 sample products once if the products table is empty."""
    if db.query(Product).count() > 0:
        return
    for item in SAMPLE_PRODUCTS:
        db.add(Product(**item, is_active=True))
    db.commit()
