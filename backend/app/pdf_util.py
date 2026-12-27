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
        kwargs["pageCompression"] = 0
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

    doc = BaseDocTemplate(buf, pagesize=A4, leftMargin=margin_x, rightMargin=margin_x, topMargin=164, bottomMargin=56)
    frame_p1 = Frame(margin_x, 56, content_w, page_h - 164 - 56, leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0, id="p1")
    frame_later = Frame(margin_x, 56, content_w, page_h - 70 - 56, leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0, id="later")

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
    s_tbl_hdr = ParagraphStyle("TH", fontName="PJS-Bold", fontSize=7.5, leading=10, textColor=C_PURPLE_TAG)
    s_tbl_test = ParagraphStyle("TT", fontName="PJS-SemiBold", fontSize=8.8, leading=11.5, textColor=C_TEXT)
    s_tbl_res = ParagraphStyle("TR", fontName="PJS-Bold", fontSize=9.2, leading=11.5, textColor=C_TEXT)
    s_tbl_res_red = ParagraphStyle("TRR", fontName="PJS-Bold", fontSize=9.2, leading=11.5, textColor=C_REVIEW_TEXT)
    s_tbl_cell = ParagraphStyle("TC", fontName="PJS-Regular", fontSize=8.5, leading=11.5, textColor=C_TEXT_SEC)
    s_tbl_prev = ParagraphStyle("TP", fontName="PJS-Regular", fontSize=8.2, leading=10.5, textColor=C_TEXT_SEC)
    s_stat_ok = ParagraphStyle("SOK", fontName="PJS-Bold", fontSize=8.4, leading=11, textColor=C_IN_RANGE_TEXT)
    s_stat_red = ParagraphStyle("SRED", fontName="PJS-Bold", fontSize=8.4, leading=11, textColor=C_REVIEW_TEXT)
    s_stat_neu = ParagraphStyle("SNEU", fontName="PJS-Regular", fontSize=8.4, leading=11, textColor=C_TEXT_SEC)
    s_body = ParagraphStyle("Body", fontName="PJS-Regular", fontSize=9.5, leading=14, textColor=C_TEXT)
    s_sub = ParagraphStyle("Sub", fontName="PJS-Regular", fontSize=8.0, leading=11, textColor=C_TEXT_SEC)
    s_sig_name = ParagraphStyle("SN", fontName="PJS-Bold", fontSize=9.2, leading=12, textColor=C_TEXT)
    s_sig_role = ParagraphStyle("SR", fontName="PJS-Regular", fontSize=8.0, leading=11, textColor=C_TEXT_SEC)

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
            ("TOPPADDING", (0, 0), (-1, 0), 10),
            ("BOTTOMPADDING", (0, 0), (-1, 0), 5),
            ("TOPPADDING", (0, 1), (-1, -1), 3.5),
            ("BOTTOMPADDING", (0, 1), (-1, -1), 3.5),
            ("BOTTOMPADDING", (0, -1), (-1, -1), 9),
            ("LEFTPADDING", (0, 0), (-1, -1), 12),
            ("RIGHTPADDING", (0, 0), (-1, -1), 12),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ]
        for r_idx in range(1, len(inner_rows) - 1):
            style_cmds.append(("LINEBELOW", (0, r_idx), (-1, r_idx), 0.5, C_BORDER_CARD))
        t.setStyle(TableStyle(style_cmds))
        return t

    visit_date_card_str = f"{friendly_date}, {visit_time}" if visit_time else friendly_date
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
            ("Visit Date", visit_date_card_str or "Not recorded"),
            ("Assigned Nurse", nurse_name or "Not recorded"),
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

    # ------------------------------------------------------------------
    # 2. Vital Measurements (clean hospital/lab table, one reading per line)
    # ------------------------------------------------------------------
    def _fmt_rng(v: float | None) -> str:
        if v is None:
            return ""
        fv = float(v)
        return str(int(fv)) if fv.is_integer() else f"{fv:g}"

    has_any_previous = (
        any(not m.get("is_first_reading", True) and m.get("measured_this_visit") for m in metrics)
        if metrics
        else any(
            c.get("previous_value") is not None and str(c.get("previous_value")).strip() != ""
            for c in (comparisons or [])
        )
    )

    table_items: list[dict] = []

    def _build_status_fields(
        measured: bool,
        has_range: bool,
        status: str,
        out_of_range: bool,
        nmin: float | None,
        nmax: float | None,
    ) -> tuple[str, str, str]:
        if not measured:
            rng_txt = f"{_fmt_rng(nmin)} – {_fmt_rng(nmax)}" if has_range else "Set by care team"
            return rng_txt, "Not done", "neu"
        rng_txt = f"{_fmt_rng(nmin)} – {_fmt_rng(nmax)}" if has_range else "Set by care team"
        if not has_range:
            return rng_txt, "—", "neu"
        if status == "higher":
            return rng_txt, "▲ Higher", "red"
        if status == "lower":
            return rng_txt, "▼ Lower", "red"
        if out_of_range:
            return rng_txt, "▲ Out of range", "red"
        return rng_txt, "● In range", "ok"

    if metrics:
        for m in metrics:
            label = str(m.get("label") or "").strip()
            unit = str(m.get("unit") or "").strip()
            measured = bool(m.get("measured_this_visit", True))
            if measured and m.get("type") == "pair" and m.get("sub_metrics"):
                for sub in m["sub_metrics"]:
                    sub_lbl = str(sub.get("label") or "").strip()
                    row_name = f"{label} · {sub_lbl}" if sub_lbl else label
                    val_raw = str(sub.get("current_value") or "—").strip()
                    has_rng = bool(sub.get("has_range"))
                    st = str(sub.get("status") or "")
                    oor = bool(sub.get("out_of_range"))
                    rng_txt, stat_txt, stat_kind = _build_status_fields(
                        True, has_rng, st, oor, sub.get("normalMin"), sub.get("normalMax")
                    )
                    prev_v = sub.get("previous_value")
                    chg = str(sub.get("change_text") or "").strip()
                    prev_str = "—" if sub.get("is_first_reading") or prev_v is None else (f"{prev_v}\n{chg}" if chg else str(prev_v))
                    table_items.append({
                        "test": row_name,
                        "result": val_raw,
                        "previous": prev_str,
                        "unit": unit,
                        "normal_range": rng_txt,
                        "status_text": stat_txt,
                        "status_kind": stat_kind,
                    })
            else:
                val_raw = str(m.get("current_value") or "—").strip() if measured else "—"
                has_rng = bool(m.get("has_range"))
                st = str(m.get("status") or "")
                oor = bool(m.get("out_of_range"))
                rng_txt, stat_txt, stat_kind = _build_status_fields(
                    measured, has_rng, st, oor, m.get("normalMin"), m.get("normalMax")
                )
                prev_v = m.get("previous_value")
                chg = str(m.get("change_text") or "").strip()
                prev_str = "—" if m.get("is_first_reading") or prev_v is None else (f"{prev_v}\n{chg}" if chg else str(prev_v))
                table_items.append({
                    "test": label,
                    "result": val_raw,
                    "previous": prev_str,
                    "unit": unit,
                    "normal_range": rng_txt,
                    "status_text": stat_txt,
                    "status_kind": stat_kind,
                })
    else:
        for vt in vitals:
            label = str(vt.get("name") or vt.get("label") or "").strip()
            val_raw = str(vt.get("value") or "—").strip()
            unit = str(vt.get("unit") or "").strip()
            cmp_row = _match_comparison(label, comparisons or [])
            vkey = _vital_key_from_name(label, unit)

            if "/" in val_raw and vkey == "bp":
                parts = [p.strip() for p in val_raw.split("/", 1)]
                for idx, (sub_lbl, sub_key) in enumerate([("Systolic (upper)", "bp_systolic"), ("Diastolic (lower)", "bp_diastolic")]):
                    sub_val = parts[idx] if idx < len(parts) else "—"
                    nmin, nmax = _default_range_for_key(sub_key)
                    has_rng = nmin is not None and nmax is not None
                    num_v = _extract_numeric(sub_val)
                    st = "in_range"
                    oor = False
                    if has_rng and num_v is not None:
                        if num_v < float(nmin):
                            st = "lower"
                            oor = True
                        elif num_v > float(nmax):
                            st = "higher"
                            oor = True
                    rng_txt, stat_txt, stat_kind = _build_status_fields(True, has_rng, st, oor, nmin, nmax)
                    table_items.append({
                        "test": f"{label} · {sub_lbl}",
                        "result": sub_val,
                        "previous": "—",
                        "unit": unit,
                        "normal_range": rng_txt,
                        "status_text": stat_txt,
                        "status_kind": stat_kind,
                    })
                continue

            rng_min = vt.get("normalMin")
            rng_max = vt.get("normalMax")
            if rng_min is None and rng_max is None:
                rng_min, rng_max = _default_range_for_key(vkey)
            has_rng = rng_min is not None and rng_max is not None
            num_v = _extract_numeric(val_raw)
            st = "in_range"
            oor = bool(vt.get("out_of_range"))
            if has_rng and num_v is not None:
                if num_v < float(rng_min):
                    st = "lower"
                    oor = True
                elif num_v > float(rng_max):
                    st = "higher"
                    oor = True
            rng_txt, stat_txt, stat_kind = _build_status_fields(True, has_rng, st, oor, rng_min, rng_max)
            prev_v = cmp_row.get("previous_value") if cmp_row else None
            chg = str(cmp_row.get("change_text") or "").strip() if cmp_row else ""
            prev_str = "—" if prev_v is None else (f"{prev_v}\n{chg}" if chg else str(prev_v))
            table_items.append({
                "test": label,
                "result": val_raw,
                "previous": prev_str,
                "unit": unit,
                "normal_range": rng_txt,
                "status_text": stat_txt,
                "status_kind": stat_kind,
            })

    if has_any_previous:
        col_widths = [
            content_w * 0.27,
            content_w * 0.11,
            content_w * 0.17,
            content_w * 0.11,
            content_w * 0.18,
            content_w * 0.16,
        ]
        header_row = [
            Paragraph("TEST", s_tbl_hdr),
            Paragraph("RESULT", s_tbl_hdr),
            Paragraph("PREVIOUS", s_tbl_hdr),
            Paragraph("UNIT", s_tbl_hdr),
            Paragraph("NORMAL RANGE", s_tbl_hdr),
            Paragraph("STATUS", s_tbl_hdr),
        ]
    else:
        col_widths = [
            content_w * 0.34,
            content_w * 0.12,
            content_w * 0.12,
            content_w * 0.23,
            content_w * 0.19,
        ]
        header_row = [
            Paragraph("TEST", s_tbl_hdr),
            Paragraph("RESULT", s_tbl_hdr),
            Paragraph("UNIT", s_tbl_hdr),
            Paragraph("NORMAL RANGE", s_tbl_hdr),
            Paragraph("STATUS", s_tbl_hdr),
        ]

    data_rows: list[list] = []
    for item in table_items:
        res_style = s_tbl_res_red if item["status_kind"] == "red" else s_tbl_res
        stat_style = (
            s_stat_red
            if item["status_kind"] == "red"
            else (s_stat_ok if item["status_kind"] == "ok" else s_stat_neu)
        )
        if has_any_previous:
            data_rows.append([
                Paragraph(_rich(item["test"], bold=True), s_tbl_test),
                Paragraph(_rich(item["result"], bold=True), res_style),
                Paragraph(_rich(item["previous"]).replace("\n", "<br/>"), s_tbl_prev),
                Paragraph(_rich(item["unit"] or "—"), s_tbl_cell),
                Paragraph(_rich(item["normal_range"]), s_tbl_cell),
                Paragraph(_rich(item["status_text"], bold=(item["status_kind"] != "neu")), stat_style),
            ])
        else:
            data_rows.append([
                Paragraph(_rich(item["test"], bold=True), s_tbl_test),
                Paragraph(_rich(item["result"], bold=True), res_style),
                Paragraph(_rich(item["unit"] or "—"), s_tbl_cell),
                Paragraph(_rich(item["normal_range"]), s_tbl_cell),
                Paragraph(_rich(item["status_text"], bold=(item["status_kind"] != "neu")), stat_style),
            ])

    def _make_vitals_table(rows_list: list[list]) -> Table:
        tbl = Table(rows_list, colWidths=col_widths, repeatRows=1)
        tbl.setStyle(TableStyle([
            ("LINEABOVE", (0, 0), (-1, 0), 1.3, C_PURPLE_MAIN),
            ("BACKGROUND", (0, 0), (-1, 0), C_HEADER_BG),
            ("LINEBELOW", (0, 0), (-1, 0), 0.8, C_BORDER_STRONG),
            ("LINEBELOW", (0, 1), (-1, -1), 0.5, C_BORDER_CARD),
            ("TOPPADDING", (0, 0), (-1, 0), 8.0),
            ("BOTTOMPADDING", (0, 0), (-1, 0), 8.0),
            ("TOPPADDING", (0, 1), (-1, -1), 9.0),
            ("BOTTOMPADDING", (0, 1), (-1, -1), 9.0),
            ("LEFTPADDING", (0, 0), (-1, -1), 6),
            ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ]))
        return tbl

    # ------------------------------------------------------------------
    # 3. Nurse Notes & Observations (plain text between two thin lines; hide if empty)
    # ------------------------------------------------------------------
    notes_flowables: list = []
    clean_notes = str(notes or "").strip()
    if clean_notes:
        notes_tbl = Table(
            [[Paragraph(_rich(clean_notes).replace("\n", "<br/>"), s_body)]],
            colWidths=[content_w],
        )
        notes_tbl.setStyle(TableStyle([
            ("LINEABOVE", (0, 0), (-1, 0), 0.7, C_BORDER_CARD),
            ("LINEBELOW", (0, 0), (-1, 0), 0.7, C_BORDER_CARD),
            ("TOPPADDING", (0, 0), (-1, -1), 8),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
            ("LEFTPADDING", (0, 0), (-1, -1), 2),
            ("RIGHTPADDING", (0, 0), (-1, -1), 2),
        ]))
        notes_flowables = [
            Paragraph("NURSE NOTES &amp; OBSERVATIONS", s_section),
            Spacer(1, 5),
            notes_tbl,
            Spacer(1, 10),
        ]

    # ------------------------------------------------------------------
    # 4. Optional Care Checklist / Extra Tests / Photos
    # ------------------------------------------------------------------
    extra_flowables: list = []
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
                ("LINEABOVE", (0, 0), (-1, 0), 0.7, C_BORDER_CARD),
                ("LINEBELOW", (0, -1), (-1, -1), 0.7, C_BORDER_CARD),
                ("TOPPADDING", (0, 0), (-1, 0), 7),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 4),
                ("TOPPADDING", (0, 1), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 1), (-1, -1), 3),
                ("BOTTOMPADDING", (0, -1), (-1, -1), 7),
                ("LEFTPADDING", (0, 0), (-1, -1), 2),
                ("RIGHTPADDING", (0, 0), (-1, -1), 2),
            ]))
            extra_flowables.append(KeepTogether([ans_card, Spacer(1, 8)]))

    if extra_tests:
        et_rows = [[Paragraph("ADDITIONAL TESTS", s_section), ""]]
        for et in extra_tests:
            tname = str(et.get("test_name") or "Test").strip()
            tval = str(et.get("result_value") or et.get("flag") or "Recorded").strip()
            et_rows.append([Paragraph(_rich(tname), s_kv_label), Paragraph(_rich(tval, bold=True), s_kv_val)])
        et_card = Table(et_rows, colWidths=[content_w * 0.55, content_w * 0.45])
        et_card.setStyle(TableStyle([
            ("SPAN", (0, 0), (1, 0)),
            ("LINEABOVE", (0, 0), (-1, 0), 0.7, C_BORDER_CARD),
            ("LINEBELOW", (0, -1), (-1, -1), 0.7, C_BORDER_CARD),
            ("TOPPADDING", (0, 0), (-1, 0), 7),
            ("BOTTOMPADDING", (0, 0), (-1, 0), 4),
            ("TOPPADDING", (0, 1), (-1, -1), 3),
            ("BOTTOMPADDING", (0, 1), (-1, -1), 3),
            ("BOTTOMPADDING", (0, -1), (-1, -1), 7),
            ("LEFTPADDING", (0, 0), (-1, -1), 2),
            ("RIGHTPADDING", (0, 0), (-1, -1), 2),
        ]))
        extra_flowables.append(KeepTogether([et_card, Spacer(1, 8)]))

    if photo_blobs:
        img_cells: list = []
        for _mime, raw in photo_blobs[:3]:
            try:
                ir = ImageReader(io.BytesIO(raw))
                iw, ih = ir.getSize()
                max_w = (content_w - 44) / 3.0
                scale = min(max_w / max(1, iw), 100.0 / max(1, ih))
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
                ("LINEABOVE", (0, 0), (-1, 0), 0.7, C_BORDER_CARD),
                ("LINEBELOW", (0, -1), (-1, -1), 0.7, C_BORDER_CARD),
                ("TOPPADDING", (0, 0), (-1, 0), 7),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 5),
                ("BOTTOMPADDING", (0, 1), (-1, 1), 8),
                ("LEFTPADDING", (0, 0), (-1, -1), 2),
                ("RIGHTPADDING", (0, 0), (-1, -1), 2),
                ("VALIGN", (0, 1), (-1, 1), "MIDDLE"),
            ]))
            extra_flowables.append(KeepTogether([p_card, Spacer(1, 8)]))

    # ------------------------------------------------------------------
    # 5. Signature Area (46px empty space + solid line, Nurse & Doctor)
    # ------------------------------------------------------------------
    sig_gap = 28.0
    sig_col_w = (content_w - sig_gap) / 2.0
    sig_block = Table(
        [
            [Spacer(1, 46), "", Spacer(1, 46)],
            [
                Paragraph(_rich(nurse_name or "Assigned Nurse", bold=True), s_sig_name),
                "",
                Paragraph(_rich(treating_doctor or "Treating Doctor", bold=True), s_sig_name),
            ],
            [
                Paragraph("Assigned Nurse", s_sig_role),
                "",
                Paragraph("Treating Doctor · Signature &amp; Date", s_sig_role),
            ],
        ],
        colWidths=[sig_col_w, sig_gap, sig_col_w],
    )
    sig_block.setStyle(TableStyle([
        ("LINEABOVE", (0, 0), (-1, 0), 1.5, C_PURPLE_MAIN),
        ("LINEBELOW", (0, 0), (0, 0), 1.0, C_TEXT_SEC),
        ("LINEBELOW", (2, 0), (2, 0), 1.0, C_TEXT_SEC),
        ("TOPPADDING", (0, 0), (-1, 0), 0),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 0),
        ("TOPPADDING", (0, 1), (-1, 1), 6),
        ("BOTTOMPADDING", (0, 1), (-1, 1), 1),
        ("TOPPADDING", (0, 2), (-1, 2), 0),
        ("BOTTOMPADDING", (0, 2), (-1, 2), 4),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
    ]))

    # ------------------------------------------------------------------
    # Assemble story with exact Page-1 fit check & 2-row tail keep-together
    # ------------------------------------------------------------------
    story: list = [KeepTogether([top_cards]), Spacer(1, 12)]

    after_table_flowables: list = []
    if data_rows and not has_any_previous:
        after_table_flowables.append(Spacer(1, 5))
        after_table_flowables.append(
            Paragraph(
                "First reading. No previous visit readings are available for comparison.",
                s_sub,
            )
        )
        after_table_flowables.append(Spacer(1, 10))
    elif data_rows:
        after_table_flowables.append(Spacer(1, 10))
    after_table_flowables.extend(notes_flowables)
    after_table_flowables.extend(extra_flowables)

    def _measure_height(flowable, w: float) -> float:
        if isinstance(flowable, KeepTogether):
            return sum(_measure_height(c, w) for c in flowable._content)
        return float(flowable.wrap(w, 10000)[1])

    if data_rows:
        vitals_heading = [Paragraph("VITAL MEASUREMENTS", s_section), Spacer(1, 6)]
        full_tbl = _make_vitals_table([header_row] + data_rows)

        avail_p1 = page_h - 164 - 56
        top_h = sum(_measure_height(f, content_w) for f in story)
        head_h = sum(_measure_height(f, content_w) for f in vitals_heading)
        tbl_h = _measure_height(full_tbl, content_w)
        after_h = sum(_measure_height(f, content_w) for f in after_table_flowables)
        sig_h = _measure_height(sig_block, content_w)

        total_h = top_h + head_h + tbl_h + after_h + sig_h
        if total_h <= avail_p1:
            story.extend(vitals_heading)
            story.append(full_tbl)
            story.extend(after_table_flowables)
            rem_space = avail_p1 - total_h
            if rem_space > 8:
                story.append(Spacer(1, rem_space))
            story.append(KeepTogether([sig_block]))
        elif len(data_rows) >= 3:
            head_tbl = _make_vitals_table([header_row] + data_rows[:-2])
            tail_tbl = _make_vitals_table([header_row] + data_rows[-2:])
            story.extend(vitals_heading)
            story.append(head_tbl)
            story.append(KeepTogether([tail_tbl] + after_table_flowables + [sig_block]))
        else:
            story.extend(vitals_heading)
            story.append(KeepTogether([full_tbl] + after_table_flowables + [sig_block]))
    else:
        story.extend(after_table_flowables)
        story.append(KeepTogether([sig_block]))

    doc.build(
        story,
        canvasmaker=lambda *a, **kw: _NumberedCanvas(
            *a, report_id=visit_id, generated_str=generated_str, header_info=header_info, **kw
        ),
    )
    return buf.getvalue()


def generate_extra_care_receipt_pdf_bytes(
    *,
    receipt_number: str,
    patient_name: str,
    care_request_id: int,
    staff_type: str,
    care_type: str,
    start_date: str,
    start_time: str,
    duration_text: str,
    amount_paise: int,
    currency: str,
    gateway_payment_id: str,
    provider: str,
    paid_at_str: str,
    terms_text: str = "",
) -> bytes:
    """Build a VivoQuest Extra Care UPI Payment Receipt PDF."""
    from io import BytesIO
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=40,
        rightMargin=40,
        topMargin=40,
        bottomMargin=40,
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "VQReceiptTitle",
        parent=styles["Heading1"],
        fontSize=18,
        textColor=colors.HexColor("#3F1FA8"),
        spaceAfter=4,
    )
    sub_style = ParagraphStyle(
        "VQReceiptSub",
        parent=styles["Normal"],
        fontSize=10,
        textColor=colors.HexColor("#5B5478"),
        spaceAfter=14,
    )
    body_style = ParagraphStyle(
        "VQReceiptBody",
        parent=styles["Normal"],
        fontSize=9.5,
        textColor=colors.HexColor("#1E1540"),
        leading=14,
    )

    rupees = amount_paise / 100.0
    rows = [
        ["Receipt Number", receipt_number or f"VQ-EC-{care_request_id}"],
        ["Care Request ID", f"#{care_request_id}"],
        ["Patient", patient_name],
        ["Staff Type", "Non-nursing Care Attendant" if staff_type == "non_nursing" else "Nursing Staff"],
        ["Care Type", care_type],
        ["Schedule", f"{start_date} · {start_time} ({duration_text})"],
        ["Payment Status", "PAID"],
        ["Amount Paid", f"{currency} {rupees:,.2f}"],
        ["Payment Provider", provider.upper()],
        ["Gateway Reference", gateway_payment_id or "—"],
        ["Paid At", paid_at_str],
    ]
    tbl = Table(rows, colWidths=[160, 340])
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#F5F2FF")),
                ("TEXTCOLOR", (0, 0), (0, -1), colors.HexColor("#3F1FA8")),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (1, 0), (1, -1), "Helvetica"),
                ("FONTSIZE", (0, 0), (-1, -1), 10),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E5DEFF")),
                ("PADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )

    story = [
        Paragraph("VivoQuest Home Care — Payment Receipt", title_style),
        Paragraph("Official payment confirmation for your Extra Care booking.", sub_style),
        tbl,
        Spacer(1, 16),
    ]
    if terms_text:
        story.append(Paragraph("<b>Accepted Terms &amp; Cancellation Policy:</b>", body_style))
        story.append(Spacer(1, 4))
        story.append(Paragraph(terms_text.replace("\n", "<br/>"), body_style))

    doc.build(story)
    return buf.getvalue()


def generate_care_case_receipt_pdf_bytes(
    *,
    receipt_number: str,
    case_number: str,
    payer_name: str,
    visit_count: int,
    amount_paise: int,
    currency: str,
    gateway_order_id: str,
    gateway_payment_id: str,
    provider: str,
    paid_at_str: str,
) -> bytes:
    """Build a non-medical VivoQuest Care Case Payment Receipt PDF."""
    from io import BytesIO
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate

    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=40, rightMargin=40, topMargin=40, bottomMargin=40)
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "VQCCReceiptTitle",
        parent=styles["Heading1"],
        fontSize=18,
        textColor=colors.HexColor("#3F1FA8"),
        spaceAfter=4,
    )
    sub_style = ParagraphStyle(
        "VQCCReceiptSub",
        parent=styles["Normal"],
        fontSize=10,
        textColor=colors.HexColor("#5B5478"),
        spaceAfter=14,
    )
    body_style = ParagraphStyle(
        "VQCCReceiptBody",
        parent=styles["Normal"],
        fontSize=9.5,
        textColor=colors.HexColor("#1E1540"),
        leading=14,
    )

    rupees = amount_paise / 100.0
    rows = [
        ["Receipt Number", receipt_number],
        ["Care Case ID", case_number],
        ["Payer", payer_name],
        ["Home Visits", f"{visit_count} visit" if visit_count == 1 else f"{visit_count} visits"],
        ["Payment Status", "PAID"],
        ["Amount Paid", f"{currency} {rupees:,.2f}"],
        ["Provider", provider.upper()],
        ["Razorpay Order ID", gateway_order_id or "—"],
        ["Razorpay Payment ID", gateway_payment_id or "—"],
        ["Paid At (IST)", paid_at_str],
    ]
    tbl = Table(rows, colWidths=[160, 340])
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#F5F2FF")),
                ("TEXTCOLOR", (0, 0), (0, -1), colors.HexColor("#3F1FA8")),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (1, 0), (1, -1), "Helvetica"),
                ("FONTSIZE", (0, 0), (-1, -1), 9.5),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#D8D2EC")),
                ("PADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story = [
        Paragraph("VivoQuest Care — Payment Receipt", title_style),
        Paragraph("Official payment confirmation (no clinical details included)", sub_style),
        tbl,
        Spacer(1, 14),
        Paragraph("Thank you for choosing VivoQuest Home Care.", body_style),
    ]
    doc.build(story)
    return buf.getvalue()
