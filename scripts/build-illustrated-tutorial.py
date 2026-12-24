from __future__ import annotations

import importlib.util
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.platypus import BaseDocTemplate, Frame, PageBreak, PageTemplate, Paragraph, Spacer, Table, TableStyle


ROOT = Path(__file__).resolve().parents[1]
MODULE_PATH = ROOT / "scripts" / "build-operation-manual.py"
SPEC = importlib.util.spec_from_file_location("prism_manual_builder", MODULE_PATH)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError("无法加载操作手册构建模块")
manual = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(manual)

OUTPUT = ROOT / "docs" / "manual" / "PRISM-H3-图文实操教程-v0.4.18.pdf"
OUTPUT_COPY = ROOT / "output" / "pdf" / OUTPUT.name
SHOTS = ROOT / "docs" / "manual" / "screenshots"
PAGE_W, PAGE_H = A4
MX = 17 * mm
MT = 18 * mm
MB = 16 * mm


def draw_page(canvas, doc):
    page = canvas.getPageNumber()
    if page == 1:
        canvas.saveState()
        canvas.setFillColor(manual.NAVY)
        canvas.rect(0, 0, PAGE_W, PAGE_H, fill=1, stroke=0)
        canvas.setFillColor(manual.ORANGE)
        canvas.rect(0, PAGE_H - 7 * mm, PAGE_W, 7 * mm, fill=1, stroke=0)
        canvas.restoreState()
        return
    canvas.saveState()
    canvas.setStrokeColor(manual.LINE)
    canvas.line(MX, PAGE_H - 12 * mm, PAGE_W - MX, PAGE_H - 12 * mm)
    canvas.setFont("PRISM-CN-Bold", 7.5)
    canvas.setFillColor(manual.ORANGE)
    canvas.drawString(MX, PAGE_H - 9 * mm, "PRISM H3 图文实操教程")
    canvas.setFont("PRISM-CN", 7)
    canvas.setFillColor(manual.MUTED)
    canvas.drawRightString(PAGE_W - MX, PAGE_H - 9 * mm, "v0.4.18")
    canvas.line(MX, 11 * mm, PAGE_W - MX, 11 * mm)
    canvas.drawString(MX, 7.5 * mm, "首帧模式 · 720P · 5 秒 · 均衡档")
    canvas.drawRightString(PAGE_W - MX, 7.5 * mm, f"{page - 1}")
    canvas.restoreState()


def title(text: str):
    return Paragraph(manual.inline(text), manual.styles["H2CN"])


def body(text: str):
    return Paragraph(manual.inline(text), manual.styles["BodyCN"])


def bullet(text: str, number: str | None = None):
    return Paragraph(manual.inline(text), manual.styles["BulletCN"], bulletText=f"{number}." if number else "•")


def step_cards(items: list[tuple[str, str]]) -> Table:
    rows = []
    for number, text in items:
        rows.append([
            Paragraph(number, manual.styles["TableHeadCN"]),
            Paragraph(manual.inline(text), manual.styles["TableCN"]),
        ])
    table = Table(rows, colWidths=[14 * mm, PAGE_W - 2 * MX - 14 * mm])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), manual.ORANGE),
        ("ROWBACKGROUNDS", (1, 0), (1, -1), [colors.white, colors.HexColor("#F7F9FB")]),
        ("BOX", (0, 0), (-1, -1), 0.5, manual.LINE),
        ("INNERGRID", (0, 0), (-1, -1), 0.4, manual.LINE),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
    ]))
    return table


def build_story():
    logo = ROOT / "electron" / "assets" / "PRISM-H3-icon.png"
    return [
        Spacer(1, 31 * mm),
        manual.fit_image(logo, 31 * mm, 31 * mm),
        Spacer(1, 11 * mm),
        Paragraph("PRISM H3", manual.styles["ManualTitle"]),
        Paragraph("图文实操教程", manual.styles["ManualTitle"]),
        Paragraph("跟着截图完成一次首帧视频任务", manual.styles["CoverSub"]),
        Spacer(1, 17 * mm),
        manual.cover_callout("本教程使用的安全起点", "首帧模式 / 720P / 5 秒 / 均衡档（10 步 + Spectrum）/ 固定 Seed / RTX 关闭"),
        Spacer(1, 52 * mm),
        Paragraph("截图过程不启动后端、不提交生成。真正操作时，顶部必须先显示“ComfyUI 在线”。", manual.styles["CoverSub"]),
        PageBreak(),

        title("第一步 · 打开前端并启动后端"),
        step_cards([
            ("1", "双击桌面的“PRISM H3 控制台”。显示离线只代表生成后端尚未运行。"),
            ("2", "点击顶部“启动后端”；首次使用时进入“连接设置”。"),
            ("3", "选中“配套 MiniMax H3”，点击“启动并连接”。"),
            ("4", "等待顶部显示“ComfyUI 在线”，并确认运行/等待为 0/0。"),
        ]),
        Spacer(1, 5 * mm),
        manual.fit_image(SHOTS / "02-settings-and-backend.png", 112 * mm, 125 * mm),
        Paragraph("连接设置中可以选择后端、修改保存目录、查看组件是否就绪。", manual.styles["SmallCN"]),
        PageBreak(),

        title("第二步 · 选择首帧并填写任务"),
        step_cards([
            ("1", "点击“首帧模式”，上传、粘贴或拖入一张已经批准的起始图。"),
            ("2", "检查预览、尺寸和比例，确认画面就是视频的起始状态。"),
            ("3", "粘贴完整提示词，填写便于识别的任务名称。"),
            ("4", "关闭“每次随机 Seed”，保留固定 Seed，方便只改变一个变量做复测。"),
        ]),
        Spacer(1, 5 * mm),
        manual.fit_image(SHOTS / "05-first-frame-example.png", 176 * mm, 135 * mm),
        Paragraph("示例截图只演示素材与参数位置，不代表可直接用于正式生成的提示词。", manual.styles["SmallCN"]),
        PageBreak(),

        title("第三步 · 设置第一次测试参数"),
        Table([[
            manual.fit_image(SHOTS / "03-generation-controls.png", 73 * mm, 145 * mm),
            Paragraph(
                '<font name="PRISM-CN-Bold" color="#FF673B">推荐设置</font><br/><br/>'
                '1. 选择“均衡”：10 步 + Spectrum。<br/><br/>'
                '2. 选择 720P（1280×736）。<br/><br/>'
                '3. 目标时长 5 秒；自动换算为 124 帧、实际约 5.17 秒。<br/><br/>'
                '4. SageAttention 显示可用时可以打开。<br/><br/>'
                '5. 本轮使用 Spectrum，不启用 Turbo；第一次测试关闭 RTX 超分，先判断原始动作与角色是否正确。<br/><br/>'
                '<font name="PRISM-CN-Bold">不要一开始就用 1080P、长时长和高倍率超分叠加测试。</font>',
                manual.styles["BodyCN"],
            ),
        ]], colWidths=[80 * mm, 89 * mm], style=TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 4),
            ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ])),
        PageBreak(),

        title("第四步 · 提交、等待和检查结果"),
        step_cards([
            ("1", "在线且组件完整时，右上按钮会显示“提交生成任务”。只点击一次。"),
            ("2", "在任务队列查看运行数量、等待数量、当前阶段和进度；第一步可能较慢。"),
            ("3", "完成后先检查身份、动作因果、镜头、手脸缺陷和声音。"),
            ("4", "方向错误先改失败的动作或时间段；方向正确但细节不足，再固定 Seed 切换标准档复测。"),
        ]),
        Spacer(1, 6 * mm),
        manual.callout("发生错误时", "控制台不会自动重试。显存不足时先降低分辨率、时长或步骤，并关闭 RTX 超分；不要连续重复提交。", manual.ORANGE_SOFT),
        Spacer(1, 7 * mm),
        body("原片的主体、动作和镜头都满意后，才考虑开启 RTX 1.5×/2× HIGH。超分只是逐帧放大，不能修复动作错误或角色漂移。"),
        PageBreak(),

        title("第五步 · 历史、保存与安全关闭"),
        manual.fit_image(SHOTS / "06-history.png", 176 * mm, 76 * mm),
        Paragraph("生成历史可播放、下载、复用参数或加入 2～4 条结果同步对比。", manual.styles["SmallCN"]),
        Spacer(1, 5 * mm),
        step_cards([
            ("1", "在“生成历史”检查并下载最终结果。复用参数时，本地素材仍需重新选择。"),
            ("2", "进入设置并打开输出目录，确认视频文件真实存在。"),
            ("3", "运行/等待变为 0/0 后点击“安全关闭”。退出前端不一定会关闭后端。"),
        ]),
        Spacer(1, 7 * mm),
        manual.callout("一页检查清单", "后端在线 · 首帧正确 · 提示词已确认 · 720P/5秒/均衡档 · 固定 Seed · RTX 关闭 · 只提交一次 · 检查原片 · 确认文件 · 安全关闭", manual.BLUE_SOFT),
    ]


def build():
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_COPY.parent.mkdir(parents=True, exist_ok=True)
    frame = Frame(MX, MB, PAGE_W - 2 * MX, PAGE_H - MT - MB, leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
    doc = BaseDocTemplate(
        str(OUTPUT), pagesize=A4,
        leftMargin=MX, rightMargin=MX, topMargin=MT, bottomMargin=MB,
        title="PRISM H3 图文实操教程 v0.4.18", author="PRISM H3",
    )
    doc.addPageTemplates([PageTemplate(id="tutorial", frames=[frame], onPage=draw_page)])
    doc.build(build_story())
    OUTPUT_COPY.write_bytes(OUTPUT.read_bytes())
    print(OUTPUT)
    print(OUTPUT_COPY)


if __name__ == "__main__":
    build()
