"""Professional pure-Python multi-page PDF generator for VivoQuest Visit Medical Reports."""

from __future__ import annotations

import struct
import textwrap
from datetime import datetime, timezone


def _pdf_escape(text: str) -> str:
    safe = (
        str(text or "")
        .replace("°", " deg ")
        .replace("•", "-")
        .replace("—", "-")
        .replace("–", "-")
        .replace("₹", "INR ")
        .replace("≥", ">=")
        .replace("≤", "<=")
    )
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _parse_jpeg_size(data: bytes) -> tuple[int, int] | None:
    """Extract (width, height) from a baseline/progressive JPEG byte stream."""
    if len(data) < 4 or data[0:2] != b"\xff\xd8":
        return None
    i = 2
    while i + 4 < len(data):
        if data[i] != 0xFF:
            i += 1
            continue
        while i < len(data) and data[i] == 0xFF:
            i += 1
        if i >= len(data):
            break
        marker = data[i]
        i += 1
        if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
            continue
        if i + 2 > len(data):
            break
        seg_len = struct.unpack(">H", data[i : i + 2])[0]
        if marker in (0xC0, 0xC1, 0xC2, 0xC3) and i + 7 <= len(data):
            height, width = struct.unpack(">HH", data[i + 3 : i + 7])
            if width > 0 and height > 0:
                return width, height
        i += seg_len
    return None


class _PdfCanvas:
    """Simple US-Letter (612x792) PDF layout builder with repeating header/footer."""

    WIDTH = 612.0
    HEIGHT = 792.0
    MARGIN_L = 42.0
    MARGIN_R = 42.0
    CONTENT_W = 612.0 - 84.0
    TOP_Y = 716.0
    BOTTOM_Y = 58.0

    def __init__(self, *, visit_id: int, generated_str: str):
        self.visit_id = visit_id
        self.generated_str = generated_str
        self.pages: list[list[str]] = []
        self.images: list[tuple[str, bytes, int, int]] = []
        self.y = self.TOP_Y
        self._new_page()

    def _new_page(self) -> None:
        self.pages.append([])
        self.y = self.TOP_Y

    def _ops(self) -> list[str]:
        return self.pages[-1]

    def ensure_space(self, needed: float) -> None:
        if self.y - needed < self.BOTTOM_Y:
            self._new_page()

    def rect(self, x: float, y: float, w: float, h: float, *, fill_rgb: tuple[float, float, float] | None = None, stroke_rgb: tuple[float, float, float] | None = None, line_w: float = 0.6) -> None:
        ops = self._ops()
        ops.append("q")
        if fill_rgb:
            ops.append(f"{fill_rgb[0]:.3f} {fill_rgb[1]:.3f} {fill_rgb[2]:.3f} rg")
        if stroke_rgb:
            ops.append(f"{stroke_rgb[0]:.3f} {stroke_rgb[1]:.3f} {stroke_rgb[2]:.3f} RG {line_w:.2f} w")
        op = "B" if (fill_rgb and stroke_rgb) else ("f" if fill_rgb else "S")
        ops.append(f"{x:.2f} {y:.2f} {w:.2f} {h:.2f} re {op}")
        ops.append("Q")

    def text(self, x: float, y: float, txt: str, *, size: float = 9.5, bold: bool = False, rgb: tuple[float, float, float] = (0.09, 0.14, 0.22)) -> None:
        font = "/F2" if bold else "/F1"
        esc = _pdf_escape(txt)
        self._ops().append(
            f"BT {font} {size:.1f} Tf {rgb[0]:.3f} {rgb[1]:.3f} {rgb[2]:.3f} rg {x:.2f} {y:.2f} Td ({esc}) Tj ET"
        )

    def section_heading(self, title: str) -> None:
        self.ensure_space(34)
        self.y -= 8
        self.rect(self.MARGIN_L, self.y - 16, self.CONTENT_W, 20, fill_rgb=(0.91, 0.96, 0.96), stroke_rgb=(0.76, 0.88, 0.87))
        self.text(self.MARGIN_L + 8, self.y - 10, title.upper(), size=9.5, bold=True, rgb=(0.06, 0.46, 0.43))
        self.y -= 24

    def key_value_grid(self, pairs: list[tuple[str, str]]) -> None:
        clean = [(k, v) for k, v in pairs if str(v or "").strip()]
        if not clean:
            return
        col_w = self.CONTENT_W / 2.0
        for idx in range(0, len(clean), 2):
            self.ensure_space(26)
            row_items = clean[idx : idx + 2]
            self.rect(self.MARGIN_L, self.y - 22, self.CONTENT_W, 22, stroke_rgb=(0.86, 0.90, 0.94), line_w=0.4)
            for c_idx, (k, v) in enumerate(row_items):
                cx = self.MARGIN_L + c_idx * col_w + 8
                self.text(cx, self.y - 9, f"{k}:", size=8.0, bold=True, rgb=(0.35, 0.42, 0.51))
                self.text(cx, self.y - 19, str(v)[:46], size=9.0, bold=False, rgb=(0.09, 0.14, 0.22))
            self.y -= 22
        self.y -= 4

    def paragraph(self, text_val: str, *, bold: bool = False, indent: float = 6.0) -> None:
        for para in str(text_val or "").splitlines() or [""]:
            chunks = textwrap.wrap(para, width=88) or [""]
            for line in chunks:
                self.ensure_space(14)
                self.text(self.MARGIN_L + indent, self.y - 10, line, size=9.2, bold=bold)
                self.y -= 13
        self.y -= 3

    def draw_table(self, headers: list[str], col_widths: list[float], rows: list[list[str]], highlight_rows: set[int] | None = None) -> None:
        if not rows:
            return
        row_h = 20.0
        self.ensure_space(row_h * 2 + 4)
        cx = self.MARGIN_L
        self.rect(self.MARGIN_L, self.y - row_h, sum(col_widths), row_h, fill_rgb=(0.06, 0.46, 0.43))
        for h, w in zip(headers, col_widths):
            self.text(cx + 5, self.y - 13, h, size=8.3, bold=True, rgb=(1.0, 1.0, 1.0))
            cx += w
        self.y -= row_h

        for r_idx, row in enumerate(rows):
            if self.y - row_h < self.BOTTOM_Y:
                self._new_page()
                cx = self.MARGIN_L
                self.rect(self.MARGIN_L, self.y - row_h, sum(col_widths), row_h, fill_rgb=(0.06, 0.46, 0.43))
                for h, w in zip(headers, col_widths):
                    self.text(cx + 5, self.y - 13, h, size=8.3, bold=True, rgb=(1.0, 1.0, 1.0))
                    cx += w
                self.y -= row_h

            is_hi = bool(highlight_rows and r_idx in highlight_rows)
            bg = (1.0, 0.95, 0.95) if is_hi else ((0.97, 0.98, 0.99) if r_idx % 2 == 1 else (1.0, 1.0, 1.0))
            self.rect(self.MARGIN_L, self.y - row_h, sum(col_widths), row_h, fill_rgb=bg, stroke_rgb=(0.84, 0.88, 0.92), line_w=0.4)
            cx = self.MARGIN_L
            for c_idx, (cell, w) in enumerate(zip(row, col_widths)):
                max_chars = max(8, int(w / 5.1))
                txt_rgb = (0.72, 0.11, 0.11) if (is_hi and c_idx in (1, 4)) else (0.09, 0.14, 0.22)
                self.text(cx + 5, self.y - 13, str(cell)[:max_chars], size=8.3, bold=(c_idx == 0 or is_hi), rgb=txt_rgb)
                cx += w
            self.y -= row_h
        self.y -= 6

    def add_jpeg(self, jpeg_bytes: bytes, caption: str) -> None:
        dims = _parse_jpeg_size(jpeg_bytes)
        if not dims:
            self.paragraph(f"- {caption} (image attached in app)")
            return
        iw, ih = dims
        max_w = 230.0
        max_h = 165.0
        scale = min(max_w / iw, max_h / ih)
        dw = iw * scale
        dh = ih * scale
        self.ensure_space(dh + 24)
        img_name = f"/Im{len(self.images) + 1}"
        self.images.append((img_name, jpeg_bytes, iw, ih))
        img_y = self.y - dh - 4
        self._ops().append(f"q {dw:.2f} 0 0 {dh:.2f} {self.MARGIN_L + 6:.2f} {img_y:.2f} cm {img_name} Do Q")
        self.rect(self.MARGIN_L + 6, img_y, dw, dh, stroke_rgb=(0.82, 0.86, 0.90), line_w=0.5)
        self.text(self.MARGIN_L + 6, img_y - 11, caption, size=8.0, rgb=(0.35, 0.42, 0.51))
        self.y = img_y - 18

    def finalize(self) -> bytes:
        total = len(self.pages)
        page_streams: list[bytes] = []
        for idx, ops in enumerate(self.pages, start=1):
            chrome: list[str] = [
                f"q 0.059 0.463 0.431 rg 0 {self.HEIGHT - 54:.2f} {self.WIDTH:.2f} 54 re f Q",
                f"BT /F2 13 Tf 1 1 1 rg {self.MARGIN_L:.2f} {self.HEIGHT - 26:.2f} Td (VIVOQUEST HOME CARE) Tj ET",
                f"BT /F1 9 Tf 0.85 0.96 0.95 rg {self.MARGIN_L:.2f} {self.HEIGHT - 41:.2f} Td (Medical Visit Report  |  Visit #{self.visit_id}) Tj ET",
                f"BT /F1 8.5 Tf 0.85 0.96 0.95 rg {self.WIDTH - 195:.2f} {self.HEIGHT - 26:.2f} Td (Generated: {_pdf_escape(self.generated_str)}) Tj ET",
                f"q 0.82 0.86 0.90 RG 0.6 w {self.MARGIN_L:.2f} 42 m {self.WIDTH - self.MARGIN_R:.2f} 42 l S Q",
                f"BT /F1 7.8 Tf 0.38 0.44 0.52 rg {self.MARGIN_L:.2f} 28 Td (Confidential Medical Information - VivoQuest Home Care  |  Report ID: VQ-{self.visit_id}) Tj ET",
                f"BT /F2 8 Tf 0.38 0.44 0.52 rg {self.WIDTH - 92:.2f} 28 Td (Page {idx} of {total}) Tj ET",
            ]
            stream_text = "\n".join(chrome + ops)
            page_streams.append(stream_text.encode("latin-1", errors="replace"))

        objs: list[bytes] = [
            b"1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n",
            b"",
            b"3 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n",
            b"4 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>endobj\n",
        ]

        xobj_entries: list[str] = []
        for img_name, img_bytes, iw, ih in self.images:
            obj_num = len(objs) + 1
            xobj_entries.append(f"{img_name} {obj_num} 0 R")
            header = (
                f"{obj_num} 0 obj<< /Type /XObject /Subtype /Image /Width {iw} /Height {ih} "
                f"/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {len(img_bytes)} >>stream\n"
            ).encode("ascii")
            objs.append(header + img_bytes + b"\nendstream endobj\n")

        xobj_dict = f"/XObject << {' '.join(xobj_entries)} >>" if xobj_entries else ""
        page_kids: list[str] = []
        for s_bytes in page_streams:
            page_obj_num = len(objs) + 1
            stream_obj_num = len(objs) + 2
            page_kids.append(f"{page_obj_num} 0 R")
            objs.append(
                f"{page_obj_num} 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> {xobj_dict} >> /Contents {stream_obj_num} 0 R >>endobj\n".encode("ascii")
            )
            objs.append(
                f"{stream_obj_num} 0 obj<< /Length {len(s_bytes)} >>stream\n".encode("ascii")
                + s_bytes
                + b"\nendstream endobj\n"
            )

        objs[1] = f"2 0 obj<< /Type /Pages /Kids [{' '.join(page_kids)}] /Count {len(page_kids)} >>endobj\n".encode("ascii")

        out = bytearray(b"%PDF-1.4\n")
        offsets = [0]
        for obj in objs:
            offsets.append(len(out))
            out.extend(obj)
        xref_pos = len(out)
        out.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("ascii"))
        for off in offsets[1:]:
            out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
        out.extend(f"trailer<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
        return bytes(out)


def build_visit_report_pdf(
    *,
    visit_id: int,
    patient_id: int | None = None,
    patient_name: str,
    patient_age: int | None,
    patient_sex: str,
    visit_date: str,
    visit_time: str,
    nurse_name: str,
    treating_doctor: str = "",
    doctor_review_status: str = "",
    follow_up_date: str = "",
    completed_at: str | None,
    vitals: list[dict],
    comparisons: list[dict] | None = None,
    answers: list[dict],
    notes: str,
    photo_count: int = 0,
    photo_blobs: list[tuple[str, bytes]] | None = None,
) -> bytes:
    """Generate a professional hospital-style multi-section PDF from real saved report data."""
    generated_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    canvas = _PdfCanvas(visit_id=visit_id, generated_str=generated_str)

    canvas.section_heading("Patient Information")
    age_sex = " / ".join(
        [x for x in [f"{patient_age} yrs" if patient_age is not None else "", patient_sex.title() if patient_sex else ""] if x]
    )
    canvas.key_value_grid([
        ("Patient Name", patient_name),
        ("Patient ID", f"VQ-PAT-{patient_id}" if patient_id else "—"),
        ("Age / Gender", age_sex or "—"),
        ("Report ID", f"VQ-{visit_id}"),
    ])

    canvas.section_heading("Visit Information")
    canvas.key_value_grid([
        ("Visit Date & Time", f"{visit_date} at {visit_time}"),
        ("Visit Status", "COMPLETED"),
        ("Assigned Nurse", nurse_name or "Assigned Nurse"),
        ("Treating Doctor", treating_doctor or "—"),
        ("Completed At", completed_at[:16].replace("T", " ") if completed_at else "—"),
        ("Follow-Up Date", follow_up_date or "—"),
    ])

    if vitals:
        canvas.section_heading("Vital Measurements & Previous Visit Comparison")
        cmp_by_label: dict[str, dict] = {}
        for c in comparisons or []:
            cmp_by_label[str(c.get("label") or "").lower()] = c

        rows: list[list[str]] = []
        hi_rows: set[int] = set()
        for idx, v in enumerate(vitals):
            name = str(v.get("name") or "Vital")
            val = str(v.get("value") or "—")
            unit = str(v.get("unit") or "")
            c_match = None
            nl = name.lower()
            if "blood pressure" in nl:
                c_match = cmp_by_label.get("blood pressure (systolic)")
            elif "pulse" in nl:
                c_match = cmp_by_label.get("pulse")
            elif "blood sugar" in nl:
                c_match = cmp_by_label.get("blood sugar")
            elif "temperature" in nl:
                c_match = cmp_by_label.get("body temperature")
            elif "spo2" in nl or "oxygen" in nl:
                c_match = cmp_by_label.get("oxygen level (spo2)")
            elif "weight" in nl:
                c_match = cmp_by_label.get("weight")

            prev_str = (
                f"{c_match['previous_value']} ({c_match['previous_date']})"
                if c_match and c_match.get("previous_value")
                else "No previous reading"
            )
            chg_str = str(c_match.get("change_text") or "No previous reading") if c_match else "No previous reading"
            if v.get("highlight") or (c_match and c_match.get("status") in ("urgent", "review")):
                hi_rows.add(idx)
            rows.append([name, val, unit, prev_str, chg_str])

        canvas.draw_table(
            ["Measurement", "Recorded", "Unit", "Previous Visit", "Change / Trend"],
            [118.0, 68.0, 48.0, 140.0, 154.0],
            rows,
            highlight_rows=hi_rows,
        )

    if answers:
        canvas.section_heading("Clinical Assessment & Care Activities")
        ans_rows: list[list[str]] = []
        ans_hi: set[int] = set()
        for idx, a in enumerate(answers):
            label = str(a.get("label") or a.get("key") or "Check")
            val = str(a.get("value") or "—")
            flag = "Flagged for Review" if a.get("highlight") else "Normal"
            if a.get("highlight"):
                ans_hi.add(idx)
            ans_rows.append([label, val, flag])
        canvas.draw_table(["Assessment / Activity", "Recorded Finding", "Status"], [240.0, 178.0, 110.0], ans_rows, highlight_rows=ans_hi)

    if notes and notes.strip():
        canvas.section_heading("Nurse Notes & Observations")
        canvas.paragraph(notes.strip())

    if doctor_review_status or treating_doctor or follow_up_date:
        canvas.section_heading("Doctor Review & Follow-Up")
        canvas.key_value_grid([
            ("Care Plan Status", doctor_review_status or "APPROVED"),
            ("Approving Doctor", treating_doctor or "—"),
            ("Scheduled Follow-Up", follow_up_date or "As advised by doctor"),
        ])

    if photo_blobs:
        canvas.section_heading(f"Visit Photo Attachments ({len(photo_blobs)})")
        for idx, (mime, raw_bytes) in enumerate(photo_blobs, start=1):
            if "jpeg" in (mime or "").lower() or "jpg" in (mime or "").lower() or raw_bytes[:2] == b"\xff\xd8":
                canvas.add_jpeg(raw_bytes, f"Visit #{visit_id} - Photo {idx}")
            else:
                canvas.paragraph(f"- Visit Photo {idx} ({mime or 'image'}) - view in VivoQuest app.")
    elif photo_count > 0:
        canvas.section_heading("Visit Photo Attachments")
        canvas.paragraph(f"{photo_count} photo(s) recorded during this visit (viewable in the VivoQuest app).")

    return canvas.finalize()
