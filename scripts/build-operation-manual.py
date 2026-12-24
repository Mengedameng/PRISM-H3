from __future__ import annotations

import os
import re
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate,
    Frame,
    Image,
    KeepTogether,
    PageBreak,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / os.environ.get("PRISM_MANUAL_SOURCE", "docs/manual/PRISM-H3-控制台操作手册-v0.4.47.md")
OUTPUT = ROOT / os.environ.get("PRISM_MANUAL_OUTPUT", "docs/manual/PRISM-H3-控制台操作手册-v0.4.47.pdf")
OUTPUT_COPY = ROOT / os.environ.get("PRISM_MANUAL_OUTPUT_COPY", f"output/pdf/{OUTPUT.name}")
SCREENSHOTS = ROOT / "docs" / "manual" / "screenshots-v0.4.47"
MANUAL_TITLE = os.environ.get("PRISM_MANUAL_TITLE", "PRISM H3 控制台操作手册")
MANUAL_VERSION = os.environ.get("PRISM_MANUAL_VERSION", "v0.4.47")
INCLUDE_SCREENSHOTS = os.environ.get("PRISM_MANUAL_SCREENSHOTS", "1") != "0"

PAGE_W, PAGE_H = A4
MARGIN_X = 17 * mm
MARGIN_TOP = 18 * mm
MARGIN_BOTTOM = 16 * mm

NAVY = colors.HexColor("#101722")
INK = colors.HexColor("#17202C")
MUTED = colors.HexColor("#657180")
ORANGE = colors.HexColor("#FF673B")
ORANGE_SOFT = colors.HexColor("#FFF0EA")
BLUE_SOFT = colors.HexColor("#EDF5FF")
LINE = colors.HexColor("#DDE3EA")
GREEN = colors.HexColor("#16845B")


def register_fonts() -> None:
    regular = Path(r"C:\Windows\Fonts\msyh.ttc")
    bold = Path(r"C:\Windows\Fonts\msyhbd.ttc")
    pdfmetrics.registerFont(TTFont("PRISM-CN", str(regular), subfontIndex=0))
    pdfmetrics.registerFont(TTFont("PRISM-CN-Bold", str(bold), subfontIndex=0))


register_fonts()

styles = getSampleStyleSheet()
styles.add(ParagraphStyle(
    name="ManualTitle", fontName="PRISM-CN-Bold", fontSize=27, leading=36,
    textColor=colors.white, alignment=TA_LEFT, spaceAfter=5 * mm,
))
styles.add(ParagraphStyle(
    name="CoverSub", fontName="PRISM-CN", fontSize=11, leading=18,
    textColor=colors.HexColor("#CFD7E2"), spaceAfter=2 * mm,
))
styles.add(ParagraphStyle(
    name="H2CN", fontName="PRISM-CN-Bold", fontSize=17, leading=23,
    textColor=NAVY, spaceAfter=4 * mm,
))
styles.add(ParagraphStyle(
    name="H3CN", fontName="PRISM-CN-Bold", fontSize=12, leading=17,
    textColor=ORANGE, spaceBefore=2 * mm, spaceAfter=2 * mm,
))
styles.add(ParagraphStyle(
    name="BodyCN", fontName="PRISM-CN", fontSize=9.2, leading=15,
    textColor=INK, spaceAfter=2.3 * mm,
))
styles.add(ParagraphStyle(
    name="BulletCN", fontName="PRISM-CN", fontSize=9, leading=14,
    textColor=INK, leftIndent=5 * mm, firstLineIndent=-3.5 * mm,
    bulletIndent=1 * mm, spaceAfter=1.4 * mm,
))
styles.add(ParagraphStyle(
    name="SmallCN", fontName="PRISM-CN", fontSize=7.5, leading=11,
    textColor=MUTED,
))
styles.add(ParagraphStyle(
    name="TableHeadCN", fontName="PRISM-CN-Bold", fontSize=7.5, leading=10,
    textColor=colors.white, alignment=TA_CENTER,
))
styles.add(ParagraphStyle(
    name="TableCN", fontName="PRISM-CN", fontSize=7.2, leading=10,
    textColor=INK,
))
styles.add(ParagraphStyle(
    name="CalloutCN", fontName="PRISM-CN", fontSize=8.6, leading=13,
    textColor=INK,
))


def inline(text: str) -> str:
    text = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    text = re.sub(r"`([^`]+)`", r'<font name="PRISM-CN-Bold" color="#FF673B">\1</font>', text)
    text = re.sub(r"\*\*([^*]+)\*\*", r'<font name="PRISM-CN-Bold">\1</font>', text)
    return text


def fit_image(path: Path, max_width: float, max_height: float) -> Image:
    image = Image(str(path))
    scale = min(max_width / image.imageWidth, max_height / image.imageHeight)
    image.drawWidth = image.imageWidth * scale
    image.drawHeight = image.imageHeight * scale
    image.hAlign = "CENTER"
    return image


class ManualDoc(BaseDocTemplate):
    pass


def draw_page(canvas, doc):
    page = canvas.getPageNumber()
    if page == 1:
        canvas.saveState()
        canvas.setFillColor(NAVY)
        canvas.rect(0, 0, PAGE_W, PAGE_H, fill=1, stroke=0)
        canvas.setFillColor(ORANGE)
        canvas.rect(0, PAGE_H - 7 * mm, PAGE_W, 7 * mm, fill=1, stroke=0)
        canvas.restoreState()
        return
    canvas.saveState()
    canvas.setStrokeColor(LINE)
    canvas.setLineWidth(0.5)
    canvas.line(MARGIN_X, PAGE_H - 12 * mm, PAGE_W - MARGIN_X, PAGE_H - 12 * mm)
    canvas.setFont("PRISM-CN-Bold", 7.5)
    canvas.setFillColor(ORANGE)
    canvas.drawString(MARGIN_X, PAGE_H - 9 * mm, MANUAL_TITLE)
    canvas.setFont("PRISM-CN", 7)
    canvas.setFillColor(MUTED)
    canvas.drawRightString(PAGE_W - MARGIN_X, PAGE_H - 9 * mm, MANUAL_VERSION)
    canvas.line(MARGIN_X, 11 * mm, PAGE_W - MARGIN_X, 11 * mm)
    canvas.drawString(MARGIN_X, 7.5 * mm, "本地 AI 视频工作台 · MiniMax H3 引擎")
    canvas.drawRightString(PAGE_W - MARGIN_X, 7.5 * mm, f"{page - 1}")
    canvas.restoreState()


def make_table(rows: list[list[str]]) -> Table:
    count = len(rows[0])
    if count == 5:
        widths = [21 * mm, 31 * mm, 31 * mm, 43 * mm, 43 * mm]
    else:
        widths = [(PAGE_W - 2 * MARGIN_X) / count] * count
    data = []
    for row_index, row in enumerate(rows):
        style = styles["TableHeadCN"] if row_index == 0 else styles["TableCN"]
        data.append([Paragraph(inline(cell), style) for cell in row])
    table = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("GRID", (0, 0), (-1, -1), 0.45, LINE),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F7F9FB")]),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    return table


def callout(title: str, body: str, color=ORANGE_SOFT) -> Table:
    content = Paragraph(
        f'<font name="PRISM-CN-Bold" color="#FF673B">{inline(title)}</font><br/>{inline(body)}',
        styles["CalloutCN"],
    )
    box = Table([[content]], colWidths=[PAGE_W - 2 * MARGIN_X])
    box.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), color),
        ("BOX", (0, 0), (-1, -1), 0.7, ORANGE),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
    ]))
    return box


def cover_callout(title: str, body: str) -> Table:
    content = Paragraph(
        f'<font name="PRISM-CN-Bold" color="#FF673B">{inline(title)}</font><br/>'
        f'<font color="#CFD7E2">{inline(body)}</font>',
        styles["CalloutCN"],
    )
    box = Table([[content]], colWidths=[PAGE_W - 2 * MARGIN_X])
    box.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#1B2635")),
        ("BOX", (0, 0), (-1, -1), 0.7, ORANGE),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
    ]))
    return box


def parse_manual() -> list:
    lines = SOURCE.read_text(encoding="utf-8").splitlines()
    story = []
    logo = ROOT / "electron" / "assets" / "PRISM-H3-icon.png"
    story.extend([
        Spacer(1, 30 * mm),
        fit_image(logo, 31 * mm, 31 * mm),
        Spacer(1, 11 * mm),
        Paragraph("PRISM H3 控制台", styles["ManualTitle"]),
        Paragraph(MANUAL_TITLE.replace("PRISM H3 控制台", "").strip(" ·"), styles["ManualTitle"]),
        Paragraph(f"{MANUAL_VERSION} · Windows 桌面客户端", styles["CoverSub"]),
        Spacer(1, 20 * mm),
        cover_callout("快速定位", "启动与连接 / 四种生成模式 / 加速与 LoRA / RTX 超分 / 无缝长视频导演台 / 历史与队列"),
        Spacer(1, 50 * mm),
        Paragraph("建议第一次使用时按第 1 节完成一遍，再根据显存与任务类型选择后续功能。", styles["CoverSub"]),
        PageBreak(),
    ])

    section = ""
    table_rows: list[list[str]] = []
    skip_header = True

    def flush_table():
        nonlocal table_rows
        if table_rows:
            if len(table_rows) > 1 and all(set(cell) <= {"-", ":"} for cell in table_rows[1]):
                table_rows.pop(1)
            story.append(make_table(table_rows))
            story.append(Spacer(1, 3 * mm))
            table_rows = []

    for raw in lines:
        line = raw.strip()
        if skip_header:
            if line.startswith("## "):
                skip_header = False
            else:
                continue
        if line.startswith("## "):
            flush_table()
            if section:
                story.append(PageBreak())
            section = line[3:].strip()
            story.append(Paragraph(inline(section), styles["H2CN"]))
            continue
        if line.startswith("### "):
            flush_table()
            story.append(Paragraph(inline(line[4:].strip()), styles["H3CN"]))
            continue
        if line.startswith("|") and line.endswith("|"):
            cells = [cell.strip() for cell in line.strip("|").split("|")]
            table_rows.append(cells)
            continue
        flush_table()
        image_match = re.fullmatch(r"!\[([^\]]*)\]\(([^)]+)\)", line)
        if image_match:
            if INCLUDE_SCREENSHOTS:
                image_path = SOURCE.parent / image_match.group(2)
                if not image_path.exists():
                    raise FileNotFoundError(f"Manual screenshot not found: {image_path}")
                story.append(Spacer(1, 2 * mm))
                story.append(fit_image(image_path, PAGE_W - 2 * MARGIN_X, 150 * mm))
                if image_match.group(1):
                    story.append(Paragraph(inline(image_match.group(1)), styles["SmallCN"]))
                story.append(Spacer(1, 2 * mm))
        elif line == "<!-- pagebreak -->":
            story.append(PageBreak())
        elif not line:
            story.append(Spacer(1, 1.2 * mm))
        elif re.match(r"^\d+\. ", line):
            number, text = line.split(". ", 1)
            story.append(Paragraph(inline(text), styles["BulletCN"], bulletText=f"{number}."))
        elif line.startswith("- "):
            story.append(Paragraph(inline(line[2:]), styles["BulletCN"], bulletText="•"))
        else:
            story.append(Paragraph(inline(line), styles["BodyCN"]))

    flush_table()
    return story


def build() -> None:
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_COPY.parent.mkdir(parents=True, exist_ok=True)
    frame = Frame(
        MARGIN_X, MARGIN_BOTTOM,
        PAGE_W - 2 * MARGIN_X, PAGE_H - MARGIN_TOP - MARGIN_BOTTOM,
        leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0,
    )
    doc = ManualDoc(
        str(OUTPUT), pagesize=A4,
        leftMargin=MARGIN_X, rightMargin=MARGIN_X,
        topMargin=MARGIN_TOP, bottomMargin=MARGIN_BOTTOM,
        title=f"{MANUAL_TITLE} {MANUAL_VERSION}",
        author="PRISM H3",
        subject="MiniMax H3 本地视频生成控制台操作说明",
    )
    doc.addPageTemplates([PageTemplate(id="manual", frames=[frame], onPage=draw_page)])
    doc.build(parse_manual())
    OUTPUT_COPY.write_bytes(OUTPUT.read_bytes())
    print(OUTPUT)
    print(OUTPUT_COPY)


if __name__ == "__main__":
    build()
