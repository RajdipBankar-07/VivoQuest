"""Unified A4 Visit Medical Report PDF generator using ReportLab with embedded Plus Jakarta Sans & Noto Sans Devanagari."""

from __future__ import annotations

import io
import os
import re
from datetime import datetime, timezone
from xml.sax.saxutils import escape as _xml_escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import (
    BaseDocTemplate,
    Frame,
    Image,
    KeepTogether,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)

# ---------------------------------------------------------------------------
# Colors (matching VivoQuest patient app purple + minimal green for In range)
# ---------------------------------------------------------------------------
C_PURPLE_MAIN = colors.HexColor("#5B33D6")
C_PURPLE_DARK = colors.HexColor("#3F1FA8")
C_PURPLE_TAG = colors.HexColor("#4B27B8")
C_HEADER_BG = colors.HexColor("#F8F6FF")
C_TAG_BG = colors.HexColor("#EDE7FF")
C_BORDER_CARD = colors.HexColor("#EAE4FB")
C_BORDER_STRONG = colors.HexColor("#E3DBFF")
C_FADED_SEG = colors.HexColor("#DDD3FA")
C_TEXT = colors.HexColor("#1E1540")
C_TEXT_SEC = colors.HexColor("#5B5478")
C_IN_RANGE_TEXT = colors.HexColor("#14693A")
C_IN_RANGE_BG = colors.HexColor("#E6F6EC")
C_REVIEW_TEXT = colors.HexColor("#A31F18")
C_REVIEW_BG = colors.HexColor("#FDE8E6")
C_WHITE = colors.white

# ---------------------------------------------------------------------------
# Font registration
# ---------------------------------------------------------------------------
_FONTS_DIR = os.path.join(os.path.dirname(__file__), "fonts")
_FONTS_REGISTERED = False


def _ensure_fonts() -> None:
    global _FONTS_REGISTERED
    if _FONTS_REGISTERED:
        return
    mapping = {
        "PJS-Regular": "PlusJakartaSans-Regular.ttf",
        "PJS-Medium": "PlusJakartaSans-Medium.ttf",
        "PJS-SemiBold": "PlusJakartaSans-SemiBold.ttf",
        "PJS-Bold": "PlusJakartaSans-Bold.ttf",
        "PJS-ExtraBold": "PlusJakartaSans-ExtraBold.ttf",
        "Devanagari-Regular": "NotoSansDevanagari-Regular.ttf",
        "Devanagari-Bold": "NotoSansDevanagari-Bold.ttf",
    }
    for name, filename in mapping.items():
        path = os.path.join(_FONTS_DIR, filename)
        if os.path.exists(path):
            pdfmetrics.registerFont(TTFont(name, path))
    _FONTS_REGISTERED = True


_DEVANAGARI_RE = re.compile(r"([\u0900-\u097F\u200c\u200d]+)")


def _rich(text: object, bold: bool = False) -> str:
    """Escape XML and switch Devanagari runs to Noto Sans Devanagari for selectable Unicode text."""
    raw = str(text or "")
    if not raw:
        return ""
    deva_font = "Devanagari-Bold" if bold else "Devanagari-Regular"
    parts = _DEVANAGARI_RE.split(raw)
    out: list[str] = []
    for part in parts:
        if not part:
            continue
        esc = _xml_escape(part)
        if _DEVANAGARI_RE.fullmatch(part):
            out.append(f'<font name="{deva_font}">{esc}</font>')
        else:
            out.append(esc)
    return "".join(out)


# ---------------------------------------------------------------------------
# Date, time, and ordinal helpers
# ---------------------------------------------------------------------------
_ORDINAL_WORDS = {
    1: "FIRST VISIT",
    2: "SECOND VISIT",
    3: "THIRD VISIT",
    4: "FOURTH VISIT",
    5: "FIFTH VISIT",
    6: "SIXTH VISIT",
    7: "SEVENTH VISIT",
    8: "EIGHTH VISIT",
    9: "NINTH VISIT",
    10: "TENTH VISIT",
}


def _ordinal_visit_label(visit_number: int) -> str:
    n = max(1, int(visit_number))
    return _ORDINAL_WORDS.get(n, f"VISIT {n}")


def _format_friendly_date(date_str: str | None) -> str:
    s = str(date_str or "").strip()
    if not s:
        return ""
    try:
        dt = datetime.strptime(s[:10], "%Y-%m-%d")
        return f"{dt.strftime('%a')} {dt.day} {dt.strftime('%b')} {dt.year}"
    except ValueError:
        return s


def _format_friendly_datetime(iso_str: str | None) -> str:
    s = str(iso_str or "").strip()
    if not s:
        return "Not recorded"
    try:
        norm = s.replace("Z", "+00:00")
        dt = datetime.fromisoformat(norm)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
            tz_label = "UTC"
        else:
            offset = dt.utcoffset()
            if offset is not None and int(offset.total_seconds()) == 19800:
                tz_label = "IST"
            elif offset is not None and int(offset.total_seconds()) == 0:
                tz_label = "UTC"
            else:
                tz_label = dt.tzname() or "UTC"
        return f"{dt.strftime('%a')} {dt.day} {dt.strftime('%b')} {dt.year}, {dt.strftime('%H:%M')} {tz_label}"
    except ValueError:
        return s


def _format_generated_now() -> str:
    now = datetime.now(timezone.utc)
    return f"{now.strftime('%a')} {now.day} {now.strftime('%b')} {now.year}, {now.strftime('%H:%M')} UTC"


# ---------------------------------------------------------------------------
# Normal-range & comparison matching (single source of truth in vitals_config)
# ---------------------------------------------------------------------------
from app.vitals_config import VITALS_SAFE_RANGES as _VITALS_SAFE_RANGES


def _default_range_for_key(vkey: str) -> tuple[float | None, float | None]:
    cfg = _VITALS_SAFE_RANGES.get(vkey)
    if not cfg:
        return (None, None)
    return (float(cfg["min"]), float(cfg["max"]))


def _vital_key_from_name(name: str, unit: str = "") -> str:
    low = (name or "").lower()
    if "blood pressure" in low or low == "bp":
        return "bp"
    if "systolic" in low:
        return "bp_systolic"
    if "diastolic" in low:
        return "bp_diastolic"
    if "spo2" in low or "oxygen" in low:
        return "spo2"
    if "pulse" in low or "heart" in low:
        return "pulse"
    if "temp" in low:
        return "temperature_c" if "c" in (unit or "").lower() else "temperature_f"
    if "sugar" in low or "glucose" in low:
        return "blood_sugar"
    if "weight" in low:
        return "weight"
    return re.sub(r"[^a-z0-9]+", "_", low).strip("_")


def _extract_numeric(val: object) -> float | None:
    m = re.search(r"-?\d+(?:\.\d+)?", str(val or ""))
    if not m:
        return None
    try:
        return float(m.group(0))
    except ValueError:
        return None


def _match_comparison(vital_name: str, comparisons: list[dict]) -> dict | None:
    low = (vital_name or "").lower()
    for c in comparisons:
        ck = (c.get("vital_key") or "").lower()
        cl = (c.get("label") or "").lower()
        if cl and (cl in low or low in cl):
            return c
        if ck == "bp_systolic" and ("blood pressure" in low or low == "bp"):
            return c
        if ck and ck in low.replace(" ", "_"):
            return c
    return None


# ---------------------------------------------------------------------------
# Numbered Canvas for "Page X of Y" footer + repeating header/footer
# ---------------------------------------------------------------------------
class _NumberedCanvas(rl_canvas.Canvas):
    def __init__(self, *args, report_id: int, generated_str: str, header_info: dict, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states: list[dict] = []
        self._report_id = report_id
        self._generated_str = generated_str
        self._header_info = header_info

    def showPage(self) -> None:
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self) -> None:
        total_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self._draw_chrome(total_pages)
            super().showPage()
        super().save()

    def _draw_logo_tile(self, x: float, y: float, size: float) -> None:
        self.saveState()
        self.setFillColor(C_PURPLE_MAIN)
        self.roundRect(x, y, size, size, 8, stroke=0, fill=1)
        # White home-heart outline inside tile
        cx = x + size / 2.0
        cy = y + size / 2.0
        self.setStrokeColor(C_WHITE)
        self.setLineWidth(1.5)
        self.setLineJoin(1)
        self.setLineCap(1)
        p = self.beginPath()
        p.moveTo(cx - 7.5, cy - 0.5)
        p.lineTo(cx, cy + 6.5)
        p.lineTo(cx + 7.5, cy - 0.5)
        p.lineTo(cx + 6.0, cy - 0.5)
        p.lineTo(cx + 6.0, cy - 6.5)
        p.lineTo(cx - 6.0, cy - 6.5)
        p.lineTo(cx - 6.0, cy - 0.5)
        p.close()
        self.drawPath(p, stroke=1, fill=0)
        # Tiny white heart inside house
        self.setFillColor(C_WHITE)
        self.circle(cx - 1.5, cy - 1.8, 1.4, stroke=0, fill=1)
        self.circle(cx + 1.5, cy - 1.8, 1.4, stroke=0, fill=1)
        hp = self.beginPath()
        hp.moveTo(cx - 2.9, cy - 2.2)
        hp.lineTo(cx + 2.9, cy - 2.2)
        hp.lineTo(cx, cy - 5.0)
        hp.close()
        self.drawPath(hp, stroke=0, fill=1)
        self.restoreState()

    def _draw_chrome(self, total_pages: int) -> None:
        page_w, page_h = A4
        page_num = self._pageNumber
        margin_x = 34.0

        self.saveState()
        if page_num == 1:
            # Full Header Banner (#F8F6FF + 3px #5B33D6 bottom border)
            header_h = 148.0
            header_y = page_h - header_h
            self.setFillColor(C_HEADER_BG)
            self.rect(0, header_y, page_w, header_h, stroke=0, fill=1)
            self.setStrokeColor(C_PURPLE_MAIN)
            self.setLineWidth(3.0)
            self.line(0, header_y, page_w, header_y)

            # Top row: logo tile + VIVOQUEST HOME CARE + Report ID
            tile_size = 32.0
            tile_y = page_h - 48.0
            self._draw_logo_tile(margin_x, tile_y, tile_size)

            self.setFont("PJS-Bold", 10.5)
            self.setFillColor(C_PURPLE_TAG)
            self.drawString(margin_x + tile_size + 10, page_h - 30.0, "VIVOQUEST HOME CARE")

            self.setFont("PJS-Regular", 8.5)
            self.setFillColor(C_TEXT_SEC)
            self.drawString(margin_x + tile_size + 10, page_h - 42.0, "Confidential Medical Information")

            self.setFont("PJS-Regular", 8.0)
            self.setFillColor(C_TEXT_SEC)
            self.drawRightString(page_w - margin_x, page_h - 29.0, "Report ID")
            self.setFont("PJS-Bold", 11.0)
            self.setFillColor(C_TEXT)
            self.drawRightString(page_w - margin_x, page_h - 43.0, f"VQ-{self._report_id}")

            # Left block: Medical Visit Report, Visit X of Y, date/time
            self.setFont("PJS-Medium", 9.5)
            self.setFillColor(C_TEXT_SEC)
            self.drawString(margin_x, page_h - 74.0, "Medical Visit Report")

            v_num = self._header_info["visit_number"]
            v_tot = self._header_info["visit_total"]
            main_label = f"Visit {v_num}"
            of_label = f" of {v_tot}"
            self.setFont("PJS-ExtraBold", 24.0)
            self.setFillColor(C_TEXT)
            self.drawString(margin_x, page_h - 102.0, main_label)
            w_main = pdfmetrics.stringWidth(main_label, "PJS-ExtraBold", 24.0)
            self.setFont("PJS-SemiBold", 12.0)
            self.setFillColor(C_TEXT)
            self.drawString(margin_x + w_main + 2, page_h - 100.0, of_label)

            self.setFont("PJS-Medium", 10.0)
            self.setFillColor(C_TEXT)
            self.drawString(margin_x, page_h - 124.0, self._header_info["date_time_str"])

            # Right block: Status pill + segmented progress bar + label
            pill_w = 114.0
            pill_h = 26.0
            pill_x = page_w - margin_x - pill_w
            pill_y = page_h - 94.0
            self.setFillColor(C_WHITE)
            self.setStrokeColor(C_PURPLE_MAIN)
            self.setLineWidth(1.1)
            self.roundRect(pill_x, pill_y, pill_w, pill_h, 13.0, stroke=1, fill=1)
            self.setFont("PJS-Bold", 9.5)
            self.setFillColor(C_PURPLE_TAG)
            self.drawCentredString(pill_x + pill_w / 2.0, pill_y + 9.0, self._header_info["status_label"])

            # Segmented progress bar
            seg_count = max(1, min(12, v_tot))
            filled_count = max(1, min(seg_count, v_num))
            total_bar_w = 156.0
            gap = 4.0
            seg_w = (total_bar_w - gap * (seg_count - 1)) / seg_count
            bar_x = page_w - margin_x - total_bar_w
            bar_y = page_h - 110.0
            for i in range(seg_count):
                sx = bar_x + i * (seg_w + gap)
                self.setFillColor(C_PURPLE_MAIN if i < filled_count else C_FADED_SEG)
                self.roundRect(sx, bar_y, seg_w, 4.5, 2.2, stroke=0, fill=1)

            self.setFont("PJS-SemiBold", 7.5)
            self.setFillColor(C_TEXT_SEC)
            self.drawRightString(page_w - margin_x, page_h - 125.0, self._header_info["progress_label"])
        else:
            # Compact continuation header on page 2+
            header_h = 54.0
            header_y = page_h - header_h
            self.setFillColor(C_HEADER_BG)
            self.rect(0, header_y, page_w, header_h, stroke=0, fill=1)
            self.setStrokeColor(C_PURPLE_MAIN)
            self.setLineWidth(2.0)
            self.line(0, header_y, page_w, header_y)

            self._draw_logo_tile(margin_x, page_h - 40.0, 26.0)
            self.setFont("PJS-Bold", 9.5)
            self.setFillColor(C_PURPLE_TAG)
            self.drawString(margin_x + 34, page_h - 24.0, "VIVOQUEST HOME CARE")
            self.setFont("PJS-Regular", 8.0)
            self.setFillColor(C_TEXT_SEC)
            self.drawString(
                margin_x + 34,
                page_h - 36.0,
                f"Medical Visit Report · Visit {self._header_info['visit_number']} of {self._header_info['visit_total']}",
            )
            self.setFont("PJS-Bold", 9.5)
            self.setFillColor(C_TEXT)
            self.drawRightString(page_w - margin_x, page_h - 30.0, f"Report ID VQ-{self._report_id}")

        # Footer on every page
        footer_y = 26.0
        self.setStrokeColor(C_BORDER_CARD)
        self.setLineWidth(0.8)
        self.line(margin_x, footer_y + 16.0, page_w - margin_x, footer_y + 16.0)
        self.setFont("PJS-Regular", 7.8)
        self.setFillColor(C_TEXT_SEC)
        self.drawString(
            margin_x,
            footer_y,
            f"Confidential Medical Information · VivoQuest Home Care · Report ID VQ-{self._report_id}",
        )
        self.drawRightString(
            page_w - margin_x,
            footer_y,
            f"Generated {self._generated_str} · Page {page_num} of {total_pages}",
        )
        self.restoreState()


# ---------------------------------------------------------------------------
# Public PDF builder (single shared generator for all roles)
# ---------------------------------------------------------------------------
def build_visit_report_pdf(
    *,
    visit_id: int,
    patient_id: int,
    patient_name: str,
    patient_age: int | None,
    patient_sex: str,
    visit_date: str,
    visit_time: str,
    nurse_name: str,
    treating_doctor: str,
    doctor_review_status: str,
    follow_up_date: str,
    completed_at: str | None,
    vitals: list[dict],
    comparisons: list[dict],
    answers: list[dict],
    notes: str,
    photo_count: int = 0,
    photo_blobs: list[tuple[str, bytes]] | None = None,
    extra_tests: list[dict] | None = None,
    metrics: list[dict] | None = None,
    visit_number: int | None = None,
    visit_total: int | None = None,
) -> bytes:
    """Build the unified A4 Visit Medical Report PDF used by all roles."""
    _ensure_fonts()

    v_num = max(1, int(visit_number or 1))
    v_tot = max(v_num, int(visit_total or v_num))
    friendly_date = _format_friendly_date(visit_date)
    date_time_str = f"{friendly_date} · {visit_time}" if visit_time else friendly_date
    progress_label = f"{_ordinal_visit_label(v_num)} · CARE PLAN PROGRESS"

    header_info = {
        "visit_number": v_num,
        "visit_total": v_tot,
        "date_time_str": date_time_str,
        "status_label": "✓ COMPLETED",
        "progress_label": progress_label,
    }
    generated_str = _format_generated_now()

    buf = io.BytesIO()
    page_w, page_h = A4
    margin_x = 34.0
    content_w = page_w - 2 * margin_x

    doc = BaseDocTemplate(buf, pagesize=A4, leftMargin=margin_x, rightMargin=margin_x, topMargin=164, bottomMargin=54)
    frame_p1 = Frame(margin_x, 54, content_w, page_h - 164 - 54, leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0, id="p1")
    frame_later = Frame(margin_x, 54, content_w, page_h - 70 - 54, leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0, id="later")

    def _switch_to_later(canv, _doc):
        _doc.handle_nextPageTemplate("later")

    doc.addPageTemplates([
        PageTemplate(id="first", frames=[frame_p1], onPageEnd=_switch_to_later),
        PageTemplate(id="later", frames=[frame_later]),
    ])

    # Paragraph styles
    s_section = ParagraphStyle("Sec", fontName="PJS-Bold", fontSize=9.0, leading=12, textColor=C_PURPLE_TAG)
    s_kv_label = ParagraphStyle("KVL", fontName="PJS-Regular", fontSize=8.5, leading=11.5, textColor=C_TEXT_SEC)
    s_kv_val = ParagraphStyle("KVV", fontName="PJS-Bold", fontSize=8.8, leading=11.5, textColor=C_TEXT, alignment=2)
    s_tile_lbl = ParagraphStyle("TL", fontName="PJS-Bold", fontSize=7.5, leading=10, textColor=C_TEXT_SEC)
    s_tile_val = ParagraphStyle("TV", fontName="PJS-ExtraBold", fontSize=18.0, leading=21, textColor=C_PURPLE_DARK)
    s_tile_unit = ParagraphStyle("TU", fontName="PJS-Medium", fontSize=8.5, leading=11, textColor=C_TEXT_SEC)
    s_tile_meta = ParagraphStyle("TM", fontName="PJS-Regular", fontSize=7.5, leading=10, textColor=C_TEXT_SEC)
    s_chip_ok = ParagraphStyle("COK", fontName="PJS-Bold", fontSize=7.5, leading=9.5, textColor=C_IN_RANGE_TEXT, alignment=1)
    s_chip_rev = ParagraphStyle("CREV", fontName="PJS-Bold", fontSize=7.5, leading=9.5, textColor=C_REVIEW_TEXT, alignment=1)
    s_body = ParagraphStyle("Body", fontName="PJS-Regular", fontSize=9.5, leading=14, textColor=C_TEXT)
    s_sub = ParagraphStyle("Sub", fontName="PJS-Regular", fontSize=8.5, leading=12, textColor=C_TEXT_SEC)
    s_bold = ParagraphStyle("Bold", fontName="PJS-Bold", fontSize=9.8, leading=13.5, textColor=C_TEXT)
    s_plan_pill_ok = ParagraphStyle("PPOK", fontName="PJS-Bold", fontSize=10.5, leading=13, textColor=C_PURPLE_TAG, alignment=1)
    s_plan_pill_neu = ParagraphStyle("PPN", fontName="PJS-Bold", fontSize=10.5, leading=13, textColor=C_TEXT_SEC, alignment=1)

    story: list = []

    # ------------------------------------------------------------------
    # 1. Patient Information & Visit Information (side-by-side cards)
    # ------------------------------------------------------------------
    age_sex_parts: list[str] = []
    if patient_age is not None:
        age_sex_parts.append(f"{patient_age} yrs")
    if patient_sex:
        age_sex_parts.append(patient_sex.strip().capitalize())
    age_sex_str = " / ".join(age_sex_parts) or "Not recorded"

    def _info_card(title: str, rows: list[tuple[str, str]], card_w: float) -> Table:
        inner_rows = [[Paragraph(_rich(title, bold=True), s_section), ""]]
        for k, v in rows:
            inner_rows.append([
                Paragraph(_rich(k), s_kv_label),
                Paragraph(_rich(v or "Not recorded", bold=True), s_kv_val),
            ])
        t = Table(inner_rows, colWidths=[card_w * 0.42, card_w * 0.58])
        style_cmds = [
            ("SPAN", (0, 0), (1, 0)),
            ("BACKGROUND", (0, 0), (-1, -1), C_WHITE),
            ("BOX", (0, 0), (-1, -1), 0.9, C_BORDER_CARD),
            ("ROUNDEDCORNERS", [12, 12, 12, 12]),
            ("TOPPADDING", (0, 0), (-1, 0), 11),
            ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
            ("TOPPADDING", (0, 1), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 1), (-1, -1), 4),
            ("BOTTOMPADDING", (0, -1), (-1, -1), 10),
            ("LEFTPADDING", (0, 0), (-1, -1), 12),
            ("RIGHTPADDING", (0, 0), (-1, -1), 12),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ]
        for r_idx in range(1, len(inner_rows) - 1):
            style_cmds.append(("LINEBELOW", (0, r_idx), (-1, r_idx), 0.5, C_BORDER_CARD))
        t.setStyle(TableStyle(style_cmds))
        return t

    gap_w = 12.0
    card_w = (content_w - gap_w) / 2.0
    pat_card = _info_card(
        "PATIENT INFORMATION",
        [
            ("Patient Name", patient_name or f"Patient #{patient_id}"),
            ("Patient ID", f"VQ-PAT-{patient_id}"),
            ("Age / Gender", age_sex_str),
            ("Report ID", f"VQ-{visit_id}"),
        ],
        card_w,
    )
    vis_card = _info_card(
        "VISIT INFORMATION",
        [
            ("Assigned Nurse", nurse_name or "Not recorded"),
            ("Treating Doctor", treating_doctor or "Not recorded"),
            ("Completed At", _format_friendly_datetime(completed_at)),
            ("Follow-Up Date", _format_friendly_date(follow_up_date) or "Not scheduled"),
        ],
        card_w,
    )
    top_cards = Table([[pat_card, "", vis_card]], colWidths=[card_w, gap_w, card_w])
    top_cards.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    story.append(KeepTogether([top_cards]))
    story.append(Spacer(1, 14))

    # ------------------------------------------------------------------
    # 2. Vital Measurements (3-column data-driven grid)
    # ------------------------------------------------------------------
    if metrics or vitals:
        story.append(Paragraph("VITAL MEASUREMENTS", s_section))
        story.append(Spacer(1, 7))

        tile_gap = 10.0
        tile_w = (content_w - 2 * tile_gap) / 3.0
        has_any_previous = (
            any(not m.get("is_first_reading", True) and m.get("measured_this_visit") for m in metrics)
            if metrics
            else any(
                c.get("previous_value") is not None and str(c.get("previous_value")).strip() != ""
                for c in (comparisons or [])
            )
        )

        def _fmt_rng(v: float | None) -> str:
            if v is None:
                return ""
            fv = float(v)
            return str(int(fv)) if fv.is_integer() else f"{fv:g}"

        tiles: list[Table] = []
        if metrics:
            for m in metrics:
                label = str(m.get("label") or "").strip()
                unit = str(m.get("unit") or "").strip()
                measured = bool(m.get("measured_this_visit", True))
                val_raw = str(m.get("current_value") or "—").strip() if measured else "—"
                has_range = bool(m.get("has_range"))
                out_of_range = bool(m.get("out_of_range"))
                status = str(m.get("status") or "")
                status_label = str(m.get("status_label") or "")

                val_markup = f'<font name="PJS-ExtraBold" size="18" color="#3F1FA8">{_xml_escape(val_raw)}</font>'
                if unit and measured:
                    val_markup += f' <font name="PJS-Medium" size="8.5" color="#5B5478">{_xml_escape(unit)}</font>'

                chip_cell: object = ""
                if measured and has_range:
                    if status == "higher":
                        chip_txt = "Higher"
                    elif status == "lower":
                        chip_txt = "Lower"
                    else:
                        chip_txt = "In range"
                    chip_style = s_chip_rev if out_of_range else s_chip_ok
                    chip_bg = C_REVIEW_BG if out_of_range else C_IN_RANGE_BG
                    chip_tbl = Table([[Paragraph(chip_txt, chip_style)]], colWidths=[52])
                    chip_tbl.setStyle(TableStyle([
                        ("BACKGROUND", (0, 0), (-1, -1), chip_bg),
                        ("ROUNDEDCORNERS", [7, 7, 7, 7]),
                        ("TOPPADDING", (0, 0), (-1, -1), 2.5),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
                        ("LEFTPADDING", (0, 0), (-1, -1), 5),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                    ]))
                    chip_cell = chip_tbl

                meta_lines: list[object] = []
                if not measured:
                    meta_lines.append(Paragraph(_rich("Not measured this visit"), s_tile_meta))
                elif m.get("type") == "pair" and m.get("sub_metrics"):
                    for sub in m["sub_metrics"]:
                        s_rng = (
                            f"Normal {_fmt_rng(sub.get('normalMin'))}–{_fmt_rng(sub.get('normalMax'))}"
                            if sub.get("has_range")
                            else "Normal range: set by your care team"
                        )
                        s_prev = "First reading" if sub.get("is_first_reading") else f"Last {sub.get('previous_value')} ({sub.get('change_text')})"
                        meta_lines.append(Paragraph(_rich(f"{sub.get('label', '')}: {s_rng}"), s_tile_meta))
                        meta_lines.append(Paragraph(_rich(s_prev), s_tile_meta))
                    if chip_cell:
                        meta_lines.insert(0, chip_cell)
                else:
                    range_str = (
                        f"Normal {_fmt_rng(m.get('normalMin'))}–{_fmt_rng(m.get('normalMax'))}"
                        if has_range
                        else "Normal range: set by your care team"
                    )
                    if chip_cell:
                        meta_row = Table(
                            [[Paragraph(_rich(range_str), s_tile_meta), chip_cell]],
                            colWidths=[tile_w - 22 - 54, 54],
                        )
                        meta_row.setStyle(TableStyle([
                            ("LEFTPADDING", (0, 0), (-1, -1), 0),
                            ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                            ("TOPPADDING", (0, 0), (-1, -1), 0),
                            ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                            ("ALIGN", (1, 0), (1, 0), "RIGHT"),
                        ]))
                        meta_lines.append(meta_row)
                    else:
                        meta_lines.append(Paragraph(_rich(range_str), s_tile_meta))

                    if m.get("is_first_reading"):
                        meta_lines.append(Paragraph(_rich("First reading"), s_tile_meta))
                    elif m.get("previous_value") is not None:
                        prev_line = f"Last visit {m.get('previous_value')} · {m.get('change_text') or ''}".strip(" ·")
                        meta_lines.append(Paragraph(_rich(prev_line), s_tile_meta))

                tile_rows = [
                    [Paragraph(_rich(label.upper(), bold=True), s_tile_lbl)],
                    [Paragraph(val_markup, s_tile_val)],
                ]
                for ml in meta_lines:
                    tile_rows.append([ml])
                if len(tile_rows) == 2:
                    tile_rows.append([Spacer(1, 12)])

                t = Table(tile_rows, colWidths=[tile_w - 22])
                t.setStyle(TableStyle([
                    ("BACKGROUND", (0, 0), (-1, -1), C_WHITE),
                    ("BOX", (0, 0), (-1, -1), 0.9, C_BORDER_CARD),
                    ("ROUNDEDCORNERS", [10, 10, 10, 10]),
                    ("TOPPADDING", (0, 0), (-1, 0), 10),
                    ("BOTTOMPADDING", (0, 0), (-1, 0), 3),
                    ("TOPPADDING", (0, 1), (-1, 1), 2),
                    ("BOTTOMPADDING", (0, 1), (-1, 1), 6),
                    ("TOPPADDING", (0, 2), (-1, -1), 2),
                    ("BOTTOMPADDING", (0, -1), (-1, -1), 10),
                    ("LEFTPADDING", (0, 0), (-1, -1), 11),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 11),
                ]))
                tiles.append(t)
        else:
            for vt in vitals:
                label = str(vt.get("name") or vt.get("label") or "").strip()
                val_raw = str(vt.get("value") or "—").strip()
                unit = str(vt.get("unit") or "").strip()
                cmp_row = _match_comparison(label, comparisons or [])

                rng_min = vt.get("normalMin")
                rng_max = vt.get("normalMax")
                if rng_min is None and rng_max is None:
                    vkey = _vital_key_from_name(label, unit)
                    if vkey == "bp":
                        vkey = "bp_systolic"
                    rng_min, rng_max = _default_range_for_key(vkey)

                status_flag = (cmp_row.get("status") if cmp_row else None) or ""
                is_review = status_flag in ("review", "urgent", "attention") or bool(vt.get("out_of_range"))
                if not is_review and rng_min is not None and rng_max is not None:
                    num_v = _extract_numeric(val_raw.split("/")[0] if "/" in val_raw else val_raw)
                    if num_v is not None and (num_v < float(rng_min) or num_v > float(rng_max)):
                        is_review = True

                has_range = rng_min is not None and rng_max is not None
                range_str = (
                    f"Normal {_fmt_rng(rng_min)}–{_fmt_rng(rng_max)}"
                    if has_range
                    else "Normal range: set by your care team"
                )

                val_markup = f'<font name="PJS-ExtraBold" size="18" color="#3F1FA8">{_xml_escape(val_raw)}</font>'
                if unit:
                    val_markup += f' <font name="PJS-Medium" size="8.5" color="#5B5478">{_xml_escape(unit)}</font>'

                chip_cell: object = ""
                if has_range:
                    chip_txt = "Review" if is_review else "In range"
                    chip_style = s_chip_rev if is_review else s_chip_ok
                    chip_bg = C_REVIEW_BG if is_review else C_IN_RANGE_BG
                    chip_tbl = Table([[Paragraph(chip_txt, chip_style)]], colWidths=[52])
                    chip_tbl.setStyle(TableStyle([
                        ("BACKGROUND", (0, 0), (-1, -1), chip_bg),
                        ("ROUNDEDCORNERS", [7, 7, 7, 7]),
                        ("TOPPADDING", (0, 0), (-1, -1), 2.5),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
                        ("LEFTPADDING", (0, 0), (-1, -1), 5),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                    ]))
                    chip_cell = chip_tbl

                meta_lines: list[object] = []
                if chip_cell:
                    meta_row = Table(
                        [[Paragraph(_rich(range_str), s_tile_meta), chip_cell]],
                        colWidths=[tile_w - 22 - 54, 54],
                    )
                    meta_row.setStyle(TableStyle([
                        ("LEFTPADDING", (0, 0), (-1, -1), 0),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                        ("TOPPADDING", (0, 0), (-1, -1), 0),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                        ("ALIGN", (1, 0), (1, 0), "RIGHT"),
                    ]))
                    meta_lines.append(meta_row)
                else:
                    meta_lines.append(Paragraph(_rich(range_str), s_tile_meta))

                if cmp_row and cmp_row.get("previous_value") is not None:
                    prev_v = cmp_row.get("previous_value")
                    chg = cmp_row.get("change_text") or ""
                    prev_line = f"Previous {prev_v}" + (f" · {chg}" if chg else "")
                    meta_lines.append(Paragraph(_rich(prev_line), s_tile_meta))

                tile_rows = [
                    [Paragraph(_rich(label.upper(), bold=True), s_tile_lbl)],
                    [Paragraph(val_markup, s_tile_val)],
                ]
                for ml in meta_lines:
                    tile_rows.append([ml])
                if len(tile_rows) == 2:
                    tile_rows.append([Spacer(1, 12)])

                t = Table(tile_rows, colWidths=[tile_w - 22])
                t.setStyle(TableStyle([
                    ("BACKGROUND", (0, 0), (-1, -1), C_WHITE),
                    ("BOX", (0, 0), (-1, -1), 0.9, C_BORDER_CARD),
                    ("ROUNDEDCORNERS", [10, 10, 10, 10]),
                    ("TOPPADDING", (0, 0), (-1, 0), 10),
                    ("BOTTOMPADDING", (0, 0), (-1, 0), 3),
                    ("TOPPADDING", (0, 1), (-1, 1), 2),
                    ("BOTTOMPADDING", (0, 1), (-1, 1), 6),
                    ("TOPPADDING", (0, 2), (-1, -1), 2),
                    ("BOTTOMPADDING", (0, -1), (-1, -1), 10),
                    ("LEFTPADDING", (0, 0), (-1, -1), 11),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 11),
                ]))
                tiles.append(t)

        # Render 3 tiles per row wrapped in KeepTogether so no tile splits across pages
        for i in range(0, len(tiles), 3):
            chunk = tiles[i : i + 3]
            while len(chunk) < 3:
                chunk.append("")  # type: ignore[arg-type]
            row_tbl = Table(
                [[chunk[0], "", chunk[1], "", chunk[2]]],
                colWidths=[tile_w, tile_gap, tile_w, tile_gap, tile_w],
            )
            row_tbl.setStyle(TableStyle([
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]))
            story.append(KeepTogether([row_tbl, Spacer(1, 10)]))

        if not has_any_previous:
            story.append(Paragraph("No previous visit readings are available for comparison.", s_sub))
            story.append(Spacer(1, 12))

    # ------------------------------------------------------------------
    # 3. Nurse Notes & Observations (hide if empty)
    # ------------------------------------------------------------------
    clean_notes = str(notes or "").strip()
    if clean_notes:
        notes_card = Table(
            [
                [Paragraph("NURSE NOTES &amp; OBSERVATIONS", s_section)],
                [Paragraph(_rich(clean_notes).replace("\n", "<br/>"), s_body)],
            ],
            colWidths=[content_w],
        )
        notes_card.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), C_WHITE),
            ("BOX", (0, 0), (-1, -1), 0.9, C_BORDER_CARD),
            ("ROUNDEDCORNERS", [12, 12, 12, 12]),
            ("TOPPADDING", (0, 0), (-1, 0), 12),
            ("BOTTOMPADDING", (0, 0), (-1, 0), 4),
            ("TOPPADDING", (0, 1), (-1, 1), 2),
            ("BOTTOMPADDING", (0, 1), (-1, 1), 12),
            ("LEFTPADDING", (0, 0), (-1, -1), 14),
            ("RIGHTPADDING", (0, 0), (-1, -1), 14),
        ]))
        story.append(KeepTogether([notes_card, Spacer(1, 12)]))

    # ------------------------------------------------------------------
    # 4. Doctor Review & Follow-Up
    # ------------------------------------------------------------------
    doc_status_raw = str(doctor_review_status or "PENDING").strip().upper()
    is_approved = doc_status_raw == "APPROVED"
    pill_bg = C_TAG_BG if is_approved else C_HEADER_BG
    pill_border = C_PURPLE_MAIN if is_approved else C_BORDER_STRONG
    pill_style = s_plan_pill_ok if is_approved else s_plan_pill_neu
    pill_label = f"✓ {doc_status_raw}" if is_approved else doc_status_raw

    status_pill = Table([[Paragraph(_rich(pill_label, bold=True), pill_style)]], colWidths=[144])
    status_pill.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), pill_bg),
        ("BOX", (0, 0), (-1, -1), 1.1, pill_border),
        ("ROUNDEDCORNERS", [14, 14, 14, 14]),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
    ]))

    right_col = Table(
        [
            [Paragraph("Care Plan Status", ParagraphStyle("CPS", fontName="PJS-Regular", fontSize=8.5, leading=11, textColor=C_TEXT_SEC, alignment=1))],
            [status_pill],
        ],
        colWidths=[150],
    )
    right_col.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
    ]))

    left_col = Table(
        [
            [Paragraph("Approving Doctor", s_kv_label)],
            [Paragraph(_rich(treating_doctor or "Pending", bold=True), s_bold)],
            [Spacer(1, 4)],
            [Paragraph("Scheduled Follow-Up", s_kv_label)],
            [Paragraph(_rich(_format_friendly_date(follow_up_date) or "Not scheduled", bold=True), s_bold)],
        ],
        colWidths=[content_w - 28 - 160],
    )
    left_col.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 1),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1),
    ]))

    doc_card = Table(
        [
            [Paragraph("DOCTOR REVIEW &amp; FOLLOW-UP", s_section), ""],
            [left_col, right_col],
        ],
        colWidths=[content_w - 28 - 156, 156],
    )
    doc_card.setStyle(TableStyle([
        ("SPAN", (0, 0), (1, 0)),
        ("BACKGROUND", (0, 0), (-1, -1), C_WHITE),
        ("BOX", (0, 0), (-1, -1), 0.9, C_BORDER_CARD),
        ("ROUNDEDCORNERS", [12, 12, 12, 12]),
        ("TOPPADDING", (0, 0), (-1, 0), 12),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
        ("TOPPADDING", (0, 1), (-1, 1), 2),
        ("BOTTOMPADDING", (0, 1), (-1, 1), 12),
        ("LEFTPADDING", (0, 0), (-1, -1), 14),
        ("RIGHTPADDING", (0, 0), (-1, -1), 14),
        ("VALIGN", (0, 1), (-1, 1), "MIDDLE"),
    ]))
    story.append(KeepTogether([doc_card, Spacer(1, 12)]))

    # ------------------------------------------------------------------
    # 5. Optional Care Checklist Answers / Extra Tests / Photos
    # ------------------------------------------------------------------
    if answers:
        ans_rows = [[Paragraph("CARE CHECKLIST", s_section), ""]]
        for ans in answers:
            q = str(ans.get("question") or ans.get("key") or "").strip()
            v = str(ans.get("value") or ans.get("answer") or "—").strip()
            if q:
                ans_rows.append([Paragraph(_rich(q), s_kv_label), Paragraph(_rich(v, bold=True), s_kv_val)])
        if len(ans_rows) > 1:
            ans_card = Table(ans_rows, colWidths=[content_w * 0.55, content_w * 0.45])
            ans_card.setStyle(TableStyle([
                ("SPAN", (0, 0), (1, 0)),
                ("BACKGROUND", (0, 0), (-1, -1), C_WHITE),
                ("BOX", (0, 0), (-1, -1), 0.9, C_BORDER_CARD),
                ("ROUNDEDCORNERS", [12, 12, 12, 12]),
                ("TOPPADDING", (0, 0), (-1, 0), 11),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 5),
                ("TOPPADDING", (0, 1), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 1), (-1, -1), 4),
                ("BOTTOMPADDING", (0, -1), (-1, -1), 10),
                ("LEFTPADDING", (0, 0), (-1, -1), 14),
                ("RIGHTPADDING", (0, 0), (-1, -1), 14),
            ]))
            story.append(KeepTogether([ans_card, Spacer(1, 12)]))

    if extra_tests:
        et_rows = [[Paragraph("ADDITIONAL TESTS", s_section), ""]]
        for et in extra_tests:
            tname = str(et.get("test_name") or "Test").strip()
            tval = str(et.get("result_value") or et.get("flag") or "Recorded").strip()
            et_rows.append([Paragraph(_rich(tname), s_kv_label), Paragraph(_rich(tval, bold=True), s_kv_val)])
        et_card = Table(et_rows, colWidths=[content_w * 0.55, content_w * 0.45])
        et_card.setStyle(TableStyle([
            ("SPAN", (0, 0), (1, 0)),
            ("BACKGROUND", (0, 0), (-1, -1), C_WHITE),
            ("BOX", (0, 0), (-1, -1), 0.9, C_BORDER_CARD),
            ("ROUNDEDCORNERS", [12, 12, 12, 12]),
            ("TOPPADDING", (0, 0), (-1, 0), 11),
            ("BOTTOMPADDING", (0, 0), (-1, 0), 5),
            ("TOPPADDING", (0, 1), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 1), (-1, -1), 4),
            ("BOTTOMPADDING", (0, -1), (-1, -1), 10),
            ("LEFTPADDING", (0, 0), (-1, -1), 14),
            ("RIGHTPADDING", (0, 0), (-1, -1), 14),
        ]))
        story.append(KeepTogether([et_card, Spacer(1, 12)]))

    if photo_blobs:
        img_cells: list = []
        for _mime, raw in photo_blobs[:3]:
            try:
                ir = ImageReader(io.BytesIO(raw))
                iw, ih = ir.getSize()
                max_w = (content_w - 44) / 3.0
                scale = min(max_w / max(1, iw), 110.0 / max(1, ih))
                img_cells.append(Image(io.BytesIO(raw), width=iw * scale, height=ih * scale))
            except Exception:
                continue
        if img_cells:
            while len(img_cells) < 3:
                img_cells.append("")
            p_card = Table(
                [
                    [Paragraph(f"VISIT PHOTOS ({photo_count or len(photo_blobs)})", s_section), "", ""],
                    img_cells,
                ],
                colWidths=[(content_w - 28) / 3.0] * 3,
            )
            p_card.setStyle(TableStyle([
                ("SPAN", (0, 0), (2, 0)),
                ("BACKGROUND", (0, 0), (-1, -1), C_WHITE),
                ("BOX", (0, 0), (-1, -1), 0.9, C_BORDER_CARD),
                ("ROUNDEDCORNERS", [12, 12, 12, 12]),
                ("TOPPADDING", (0, 0), (-1, 0), 11),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
                ("BOTTOMPADDING", (0, 1), (-1, 1), 12),
                ("LEFTPADDING", (0, 0), (-1, -1), 14),
                ("RIGHTPADDING", (0, 0), (-1, -1), 14),
                ("VALIGN", (0, 1), (-1, 1), "MIDDLE"),
            ]))
            story.append(KeepTogether([p_card, Spacer(1, 12)]))

    doc.build(
        story,
        canvasmaker=lambda *a, **kw: _NumberedCanvas(
            *a, report_id=visit_id, generated_str=generated_str, header_info=header_info, **kw
        ),
    )
    return buf.getvalue()
