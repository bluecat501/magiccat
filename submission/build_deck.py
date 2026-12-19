"""
Generate the 12-slide final submission presentation draft for Magic Cat Defense.
Output: submission/MagicCatDefense_專案簡報.pptx
"""

from pathlib import Path
from PIL import Image, ImageEnhance
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.dml import MSO_LINE_DASH_STYLE
from pptx.oxml.xmlchemy import OxmlElement
from pptx.oxml.ns import qn

ROOT = Path(__file__).resolve().parent.parent
SUBMISSION_DIR = ROOT / "submission"
ASSETS = ROOT / "magic-cat-defense" / "assets"
TRAIN = ROOT / "magic-cat-defense" / "train"
ARCHIVE_ASSETS = ROOT / "archive" / "photobooth-prototype" / "assets"

OUT_PPTX = SUBMISSION_DIR / "MagicCatDefense_專案簡報.pptx"
TMP_COVER_BG = SUBMISSION_DIR / "_tmp_cover_bg.jpg"

# Dark storybook palette matching Magic Cat Defense
BG_DARK = RGBColor(0x12, 0x15, 0x26)        # #121526 deep midnight ink
CARD_BG = RGBColor(0x1C, 0x21, 0x38)        # #1C2138 card surface
CARD_BG_ALT = RGBColor(0x18, 0x1D, 0x33)    # #181D33 placeholder fill
BORDER_SUBTLE = RGBColor(0x2F, 0x37, 0x59)  # #2F3759 subtle border
TEXT_PRIMARY = RGBColor(0xF4, 0xEF, 0xE6)   # #F4EFE6 warm ivory
TEXT_MUTED = RGBColor(0xB8, 0xB3, 0xC7)     # #B8B3C7 muted lavender gray
GOLD = RGBColor(0xE6, 0xB9, 0x4C)           # #E6B94C warm ochre-gold
CERULEAN = RGBColor(0x5A, 0xA9, 0xD6)       # #5AA9D6 cerulean ink
SAGE = RGBColor(0x5D, 0xB8, 0x82)           # #5DB882 sage emerald
TERRACOTTA = RGBColor(0xE0, 0x7B, 0x4F)     # #E07B4F terracotta

FONT_NAME = "Microsoft JhengHei"
SLIDE_W = Inches(13.333)
SLIDE_H = Inches(7.5)


def set_run_font(run, size_pt, color=TEXT_PRIMARY, bold=False, italic=False):
    run.font.name = FONT_NAME
    run.font.size = Pt(size_pt)
    run.font.color.rgb = color
    run.font.bold = bold
    run.font.italic = italic
    # Set East Asian font explicitly for consistent CJK rendering
    rPr = run._r.get_or_add_rPr()
    ea = rPr.find(qn("a:ea"))
    if ea is None:
        ea = OxmlElement("a:ea")
        rPr.append(ea)
    ea.set("typeface", FONT_NAME)


def set_slide_bg(slide, color=BG_DARK):
    bg = slide.background
    fill = bg.fill
    fill.solid()
    fill.fore_color.rgb = color


def add_rect(slide, x, y, w, h, fill_color=CARD_BG, border_color=BORDER_SUBTLE, border_pt=1.0, rounded=True, dash=None):
    shape_type = MSO_SHAPE.ROUNDED_RECTANGLE if rounded else MSO_SHAPE.RECTANGLE
    shape = slide.shapes.add_shape(shape_type, Inches(x), Inches(y), Inches(w), Inches(h))
    if rounded and shape.adjustments:
        shape.adjustments[0] = 0.04
    if fill_color is None:
        shape.fill.background()
    else:
        shape.fill.solid()
        shape.fill.fore_color.rgb = fill_color
    if border_color is None:
        shape.line.fill.background()
    else:
        shape.line.color.rgb = border_color
        shape.line.width = Pt(border_pt)
        if dash is not None:
            shape.line.dash_style = dash
    return shape


def add_textbox(slide, x, y, w, h, text="", size_pt=14, color=TEXT_PRIMARY, bold=False, italic=False,
                align=PP_ALIGN.LEFT, valign=MSO_ANCHOR.TOP, line_spacing=1.22, margin_in=0.0):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = valign
    tf.margin_left = Inches(margin_in)
    tf.margin_right = Inches(margin_in)
    tf.margin_top = Inches(margin_in)
    tf.margin_bottom = Inches(margin_in)
    if text:
        p = tf.paragraphs[0]
        p.alignment = align
        p.line_spacing = line_spacing
        r = p.add_run()
        r.text = text
        set_run_font(r, size_pt, color=color, bold=bold, italic=italic)
    return tb


def add_bullets(slide, x, y, w, h, items, size_pt=14, color=TEXT_PRIMARY, space_after_pt=6, line_spacing=1.2):
    """items: list of str OR tuple (bold_prefix, rest_text)"""
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = Inches(0.0)
    tf.margin_right = Inches(0.0)
    tf.margin_top = Inches(0.0)
    tf.margin_bottom = Inches(0.0)

    for idx, item in enumerate(items):
        p = tf.paragraphs[0] if idx == 0 else tf.add_paragraph()
        p.alignment = PP_ALIGN.LEFT
        p.line_spacing = line_spacing
        p.space_after = Pt(space_after_pt)

        bullet_r = p.add_run()
        bullet_r.text = "• "
        set_run_font(bullet_r, size_pt, color=GOLD, bold=True)

        if isinstance(item, tuple):
            prefix, rest = item
            r1 = p.add_run()
            r1.text = prefix
            set_run_font(r1, size_pt, color=color, bold=True)
            r2 = p.add_run()
            r2.text = rest
            set_run_font(r2, size_pt, color=TEXT_MUTED, bold=False)
        else:
            r = p.add_run()
            r.text = item
            set_run_font(r, size_pt, color=color, bold=False)
    return tb


def add_picture_fit(slide, img_path, box_x, box_y, box_w, box_h):
    """Scale and center an image strictly preserving aspect ratio inside the given box (inches)."""
    with Image.open(img_path) as im:
        iw, ih = im.size
    ratio = iw / ih
    box_ratio = box_w / box_h
    if ratio > box_ratio:
        draw_w = box_w
        draw_h = box_w / ratio
    else:
        draw_h = box_h
        draw_w = box_h * ratio
    px = box_x + (box_w - draw_w) / 2.0
    py = box_y + (box_h - draw_h) / 2.0
    return slide.shapes.add_picture(str(img_path), Inches(px), Inches(py), width=Inches(draw_w), height=Inches(draw_h))


def add_placeholder_box(slide, x, y, w, h, title, hint):
    add_rect(slide, x, y, w, h, fill_color=CARD_BG_ALT, border_color=GOLD, border_pt=1.5,
             rounded=True, dash=MSO_LINE_DASH_STYLE.DASH)
    tb = slide.shapes.add_textbox(Inches(x + 0.2), Inches(y + 0.15), Inches(w - 0.4), Inches(h - 0.3))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    p1 = tf.paragraphs[0]
    p1.alignment = PP_ALIGN.CENTER
    p1.space_after = Pt(6)
    r1 = p1.add_run()
    r1.text = title
    set_run_font(r1, 14, color=GOLD, bold=True)

    p2 = tf.add_paragraph()
    p2.alignment = PP_ALIGN.CENTER
    p2.line_spacing = 1.25
    r2 = p2.add_run()
    r2.text = hint
    set_run_font(r2, 11, color=TEXT_MUTED, bold=False)


def add_header_and_footer(slide, title, subtitle, page_num):
    set_slide_bg(slide)
    add_textbox(slide, 0.6, 0.38, 11.8, 0.62, title, size_pt=28, color=TEXT_PRIMARY, bold=True)
    if subtitle:
        add_textbox(slide, 0.6, 0.98, 11.8, 0.35, subtitle, size_pt=13, color=TEXT_MUTED)
    add_textbox(slide, 0.6, 7.05, 8.5, 0.3, "Magic Cat Defense ｜ 期末專案簡報", size_pt=10, color=TEXT_MUTED)
    add_textbox(slide, 12.0, 7.05, 0.75, 0.3, f"{page_num} / 12", size_pt=10, color=TEXT_MUTED, align=PP_ALIGN.RIGHT)


def set_notes(slide, text):
    notes_slide = slide.notes_slide
    notes_slide.notes_text_frame.text = text


def make_dark_cover_bg():
    src = ASSETS / "menu-bg.jpg"
    with Image.open(src).convert("RGB") as im:
        dark = ImageEnhance.Brightness(im).enhance(0.28)
        dark = ImageEnhance.Color(dark).enhance(0.75)
        dark.save(TMP_COVER_BG, quality=90)


def set_cell_style(cell, text, size_pt=12, color=TEXT_PRIMARY, bold=False, fill_color=None, align=PP_ALIGN.LEFT):
    if fill_color is not None:
        cell.fill.solid()
        cell.fill.fore_color.rgb = fill_color
    cell.vertical_anchor = MSO_ANCHOR.MIDDLE
    cell.margin_left = Inches(0.12)
    cell.margin_right = Inches(0.12)
    cell.margin_top = Inches(0.08)
    cell.margin_bottom = Inches(0.08)
    tf = cell.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = align
    p.line_spacing = 1.18
    r = p.add_run()
    r.text = text
    set_run_font(r, size_pt, color=color, bold=bold)


def set_table_borders(table, border_hex="2F3759"):
    tblPr = table._tbl.tblPr
    for child in list(tblPr):
        if child.tag.endswith(("tableStyleId",)):
            tblPr.remove(child)
    for row in table.rows:
        for cell in row.cells:
            tcPr = cell._tc.get_or_add_tcPr()
            for side in ("lnL", "lnR", "lnT", "lnB"):
                existing = tcPr.find(qn(f"a:{side}"))
                if existing is not None:
                    tcPr.remove(existing)
                ln = OxmlElement(f"a:{side}")
                ln.set("w", "9525")  # ~0.75pt
                ln.set("cap", "flat")
                solid = OxmlElement("a:solidFill")
                srgb = OxmlElement("a:srgbClr")
                srgb.set("val", border_hex)
                solid.append(srgb)
                ln.append(solid)
                tcPr.append(ln)


def build_deck():
    prs = Presentation()
    prs.slide_width = SLIDE_W
    prs.slide_height = SLIDE_H
    blank = prs.slide_layouts[6]

    make_dark_cover_bg()

    # =========================================================================
    # SLIDE 1 — Cover Page
    # =========================================================================
    s1 = prs.slides.add_slide(blank)
    set_slide_bg(s1)
    s1.shapes.add_picture(str(TMP_COVER_BG), Inches(0), Inches(0), width=SLIDE_W, height=SLIDE_H)

    add_textbox(s1, 0.75, 0.85, 7.6, 0.4, "期末專題報告 ｜ 瀏覽器端體感魔法防禦遊戲", size_pt=14, color=GOLD, bold=True)
    add_textbox(s1, 0.75, 1.35, 7.8, 0.95, "Magic Cat Defense", size_pt=44, color=TEXT_PRIMARY, bold=True)
    add_textbox(
        s1, 0.75, 2.32, 7.5, 0.85,
        "結合 MediaPipe Hands 手勢結印與雙自訓神經網路（MLP）的\n暗夜手繪故事書風格即時塔防遊戲",
        size_pt=18, color=TEXT_MUTED, line_spacing=1.35
    )

    # Prominent links box required on cover page
    add_rect(s1, 0.75, 3.65, 7.45, 2.65, fill_color=RGBColor(0x16, 0x1A, 0x30), border_color=GOLD, border_pt=1.8, rounded=True)
    add_textbox(s1, 1.05, 3.9, 6.9, 0.4, "專案展示連結（繳交前請替換並確認設為公開／不公開）", size_pt=14, color=GOLD, bold=True)
    add_bullets(
        s1, 1.05, 4.38, 6.9, 1.75,
        [
            ("YouTube Demo 影片（3 分鐘內）：", "［請貼上公開／不公開連結］"),
            ("線上遊玩連結（GitHub Pages）：", "［請貼上 .../magic-cat-defense/ 連結］"),
            ("GitHub 程式碼連結（Public Repo）：", "［請貼上 GitHub Repository 連結］"),
        ],
        size_pt=13.5, space_after_pt=10, line_spacing=1.25
    )

    add_textbox(s1, 0.75, 6.6, 7.5, 0.4, "作者：［請填寫姓名／學號］ ｜ 繳交期限：2026/12/21（一）23:59", size_pt=12, color=TEXT_MUTED)
    add_picture_fit(s1, ASSETS / "cat-cast-v2.png", 8.55, 1.15, 4.25, 5.25)

    set_notes(s1, "封面頁：開場介紹《Magic Cat Defense》是一款結合 MediaPipe 手勢追蹤與自訓 MLP 神經網路的瀏覽器魔法防禦遊戲。提醒確認首頁三個連結（特別是 3 分鐘內的 YouTube Demo 影片）都能正常開啟。")

    # =========================================================================
    # SLIDE 2 — Project Motivation & Objectives
    # =========================================================================
    s2 = prs.slides.add_slide(blank)
    add_header_and_footer(s2, "專案動機與目標", "把課堂學到的神經網路模型，真正落地成可即時遊玩的體感網頁遊戲", 2)

    cards_s2 = [
        ("目標使用者", CERULEAN, "喜歡休閒動作遊戲、想體驗「免額外硬體」體感互動的玩家與課堂評審，只需一般筆電網路攝影機即可開玩。"),
        ("想解決的問題", TERRACOTTA, "傳統網頁遊戲多依賴鍵盤滑鼠，互動感單一；而課堂訓練的模型常停留在離線準確率，缺乏即時推論與遊戲回饋。"),
        ("創新切入點", SAGE, "將「手勢結印攻擊／雙拳護盾」與「子彈時間畫符咒大招」結合，讓雙自訓 MLP 在瀏覽器零依賴即時運作。"),
    ]
    cy = 1.62
    for title_c, accent, body in cards_s2:
        add_rect(s2, 0.6, cy, 5.8, 1.48, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
        add_textbox(s2, 0.9, cy + 0.2, 5.2, 0.35, title_c, size_pt=16, color=accent, bold=True)
        add_textbox(s2, 0.9, cy + 0.6, 5.2, 0.72, body, size_pt=13.5, color=TEXT_PRIMARY, line_spacing=1.28)
        cy += 1.72

    # Right column: corridor preview + 5-step game loop
    add_rect(s2, 6.75, 1.62, 5.98, 2.75, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
    add_picture_fit(s2, ASSETS / "corridor-stage1.jpg", 6.9, 1.76, 5.68, 2.47)

    add_rect(s2, 6.75, 4.62, 5.98, 1.98, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
    add_textbox(s2, 7.05, 4.8, 5.4, 0.35, "核心遊戲循環（3 關完整體驗）", size_pt=15.5, color=GOLD, bold=True)
    steps = [
        ("1. 啟動鏡頭", CERULEAN),
        ("2. 360° 結印", CERULEAN),
        ("3. 雙拳開盾", SAGE),
        ("4. Boss 格擋", TERRACOTTA),
        ("5. 畫符大招", GOLD),
    ]
    sx = 7.0
    for idx, (label, col) in enumerate(steps):
        add_rect(s2, sx, 5.32, 1.0, 0.68, fill_color=CARD_BG_ALT, border_color=col, border_pt=1.2, rounded=True)
        add_textbox(s2, sx + 0.04, 5.38, 0.92, 0.56, label, size_pt=10.5, color=TEXT_PRIMARY, bold=True,
                    align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE)
        if idx < len(steps) - 1:
            add_textbox(s2, sx + 0.99, 5.47, 0.14, 0.36, "›", size_pt=14, color=GOLD, bold=True, align=PP_ALIGN.CENTER)
        sx += 1.12
    add_textbox(s2, 7.05, 6.12, 5.4, 0.3, "第 3 關（Bell Tower Spire）通關後完成整體遊戲循環", size_pt=11, color=TEXT_MUTED)

    set_notes(s2, "說明設計動機：目標使用者是一般有筆電攝影機的玩家，解決傳統鍵盤滑鼠互動單調與模型停留在 Notebook 無法即時體驗的問題，用 5 步核心循環完整串起 3 個關卡。")

    # =========================================================================
    # SLIDE 3 — Models Overview (2x2 grid)
    # =========================================================================
    s3 = prs.slides.add_slide(blank)
    add_header_and_footer(s3, "使用模型與技術架構總覽", "四類模型協同運作：視覺骨架偵測 ＋ 兩組自訓神經網路 ＋ 生成式 AI 輔助", 3)

    grid_items = [
        (0.6, 1.62, CERULEAN, "21 點", "MediaPipe Hands", "即時手部骨架關鍵點追蹤",
         "透過瀏覽器攝影機即時輸出 21 個 (x, y) 手部關節座標，經平移與尺度歸一化為 42 維特徵，作為攻擊／護盾／大招手勢的輸入來源。"),
        (6.82, 1.62, GOLD, "99.1%", "自訓手勢分類 MLP（PyTorch）", "42 → 64 → 32 → 7 ｜ Dropout 0.15",
         "自建 collect.html 收集 2,227 筆訓練／558 筆驗證樣本，區分 5 種攻擊手勢、雙拳護盾與掌心大招；匯出 JSON 權重至前端零依賴推論。"),
        (0.6, 4.25, SAGE, "98.22%", "自訓大招符咒 MLP（6×64 ReLU）", "延伸課堂《古博誠的神經網路》架構",
         "輸入 28×28 灰階圖（784 維），經 6 層 64 神經元隱藏層輸出 5 類符咒機率（1,800 訓練／450 驗證），支援亂畫負樣本 OTHER 拒識。"),
        (6.82, 4.25, TERRACOTTA, "輔助", "生成式 AI 協作（美術＋開發）", "Nano Banana 生圖 ＋ 對話式 AI 除錯",
         "用於產出手繪暗夜故事書風格角色／Boss／背景原圖，以及輔助除錯與重構。所有素材皆經人工去背、裁切與風格統合，程式亦經理解改寫。"),
    ]
    for gx, gy, col, stat, heading, sub, desc in grid_items:
        add_rect(s3, gx, gy, 5.9, 2.38, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
        add_textbox(s3, gx + 0.3, gy + 0.25, 1.65, 0.85, stat, size_pt=30, color=col, bold=True, valign=MSO_ANCHOR.MIDDLE)
        add_textbox(s3, gx + 2.02, gy + 0.28, 3.6, 0.4, heading, size_pt=16, color=TEXT_PRIMARY, bold=True)
        add_textbox(s3, gx + 2.02, gy + 0.68, 3.6, 0.32, sub, size_pt=11.5, color=col, bold=True)
        add_textbox(s3, gx + 0.3, gy + 1.18, 5.3, 1.0, desc, size_pt=13, color=TEXT_MUTED, line_spacing=1.28)

    set_notes(s3, "總覽四類模型：MediaPipe Hands 提供骨架輸入，兩個核心自訓 MLP（手勢 99.1%、符咒 98.22%）都匯出純 JSON 在前端即時推論，不需額外後端伺服器；生成式 AI 則明確標示為輔助工具，詳見 Slide 6。")

    # =========================================================================
    # SLIDE 4 — Model 1: Gesture MLP
    # =========================================================================
    s4 = prs.slides.add_slide(blank)
    add_header_and_footer(s4, "模型一：手勢資料收集與 PyTorch MLP 訓練", "從自建採樣工具 collect.html 到前端 gesture.js 純 JSON 零依賴推論", 4)

    add_rect(s4, 0.6, 1.62, 5.55, 5.05, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
    add_textbox(s4, 0.9, 1.88, 5.0, 0.4, "特徵工程與模型設計", size_pt=18, color=GOLD, bold=True)
    add_bullets(
        s4, 0.9, 2.4, 4.95, 3.9,
        [
            ("資料收集工具：", "自建 collect.html 錄製即時手勢並匯出 gesture_dataset.csv（共 2,785 筆，訓練 2,227／驗證 558）。"),
            ("42 維歸一化特徵：", "取 MediaPipe 21 個關鍵點相對手腕歸一化，消除左右手位置與鏡頭遠近差異。"),
            ("7 類手勢分工：", "5 種攻擊結印（POINT / PEACE / OK / THUMB / SHAKA）、雙拳護盾（FIST）、掌心大招（PALM）。"),
            ("穩定推論防護：", "設定信心閾值 0.78 過濾過渡手勢，避免誤觸發導致結印被判錯歸零。"),
            ("輕量部署：", "訓練腳本 train_mlp.py 匯出純 JSON 權重（gesture_mlp.json），遊戲端以原生 JS 前向傳播即時分類。"),
        ],
        size_pt=13.5, space_after_pt=10, line_spacing=1.24
    )

    add_rect(s4, 6.45, 1.62, 6.28, 5.05, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
    add_textbox(s4, 6.75, 1.85, 5.7, 0.35, "驗證集混淆矩陣（Val Accuracy = 99.1%）", size_pt=15, color=CERULEAN, bold=True)
    add_picture_fit(s4, TRAIN / "confusion_matrix.png", 6.65, 2.28, 5.88, 3.9)
    add_textbox(s4, 6.75, 6.25, 5.7, 0.3, "資料來源：magic-cat-defense/train/confusion_matrix.png", size_pt=10.5, color=TEXT_MUTED, align=PP_ALIGN.CENTER)

    set_notes(s4, "介紹手勢分類 MLP：使用 collect.html 自收 2,785 筆樣本，經過 42 維特徵歸一化與 Dropout 訓練，驗證準確率達 99.1%。特別加上 0.78 信心閾值，減少玩家變換手勢瞬間的誤判。")

    # =========================================================================
    # SLIDE 5 — Model 2: Spell 28x28 MLP
    # =========================================================================
    s5 = prs.slides.add_slide(blank)
    add_header_and_footer(s5, "模型二：大招符咒 28×28 MLP 訓練", "延伸課堂《古博誠的神經網路》6 層 × 64 神經元架構，加入負樣本拒識", 5)

    add_rect(s5, 0.6, 1.62, 4.95, 5.05, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
    add_textbox(s5, 0.88, 1.88, 4.4, 0.4, "網路結構與關鍵解法", size_pt=18, color=SAGE, bold=True)
    add_bullets(
        s5, 0.88, 2.4, 4.4, 3.95,
        [
            ("對齊課堂架構：", "28×28 灰階圖拉平為 784 維 → 6 層全連接層（每層 64 神經元＋ReLU）→ 5 類 Softmax。"),
            ("5 種輸出類別：", "五芒星、沙漏、雙三角、閃電，以及 OTHER 亂畫負樣本（防隨便揮手也能放招）。"),
            ("訓練規模：", "1,800 筆訓練／450 筆驗證，支援 collect_spell.html 手繪資料與合成增強資料混合訓練。"),
            ("關鍵工程解法：", "Python 訓練與前端 JS 推論共用完全相同的解析線段距離＋高斯筆刷光柵化參數（grid=28, span=20, sigma=0.95），徹底解決訓練與實測特徵分佈偏移。"),
        ],
        size_pt=13, space_after_pt=10, line_spacing=1.24
    )

    # Right column: 3 real training visuals
    add_rect(s5, 5.82, 1.62, 3.35, 2.68, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
    add_picture_fit(s5, TRAIN / "spell_samples_preview.png", 5.95, 1.72, 3.09, 2.22)
    add_textbox(s5, 5.92, 3.97, 3.15, 0.25, "28×28 符咒光柵化樣本預覽", size_pt=10.5, color=TEXT_MUTED, align=PP_ALIGN.CENTER)

    add_rect(s5, 9.38, 1.62, 3.35, 2.68, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
    add_picture_fit(s5, TRAIN / "spell_confusion_matrix.png", 9.51, 1.72, 3.09, 2.22)
    add_textbox(s5, 9.48, 3.97, 3.15, 0.25, "符咒驗證集混淆矩陣（98.22%）", size_pt=10.5, color=TEXT_MUTED, align=PP_ALIGN.CENTER)

    add_rect(s5, 5.82, 4.48, 6.91, 2.19, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
    add_picture_fit(s5, TRAIN / "spell_training_curve.png", 5.96, 4.58, 6.63, 1.78)
    add_textbox(s5, 5.92, 6.38, 6.7, 0.25, "訓練與驗證曲線（收斂穩定，無明顯過擬合）", size_pt=10.5, color=TEXT_MUTED, align=PP_ALIGN.CENTER)

    set_notes(s5, "這頁展示大招符咒辨識模型，刻意延伸課堂《古博誠的神經網路》作業的 6 層 64 神經元結構。最大工程亮點是 Python 訓練與瀏覽器 JS 推論共用同一組高斯筆刷光柵化參數，確保畫出來的線條和訓練集一致。")

    # =========================================================================
    # SLIDE 6 — Generative AI Disclosure & Interface Evidence (註二專頁)
    # =========================================================================
    s6 = prs.slides.add_slide(blank)
    add_header_and_footer(s6, "生成式 AI 使用說明與操作介面佐證", "依課程規定註二：清楚揭露協助範圍、個人理解調整，並附 Prompt 與介面小圖截圖", 6)

    add_rect(s6, 0.6, 1.62, 5.45, 5.05, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
    add_textbox(s6, 0.9, 1.88, 4.9, 0.4, "AI 協助項目與我的理解／修改", size_pt=17.5, color=GOLD, bold=True)
    add_bullets(
        s6, 0.9, 2.4, 4.85, 3.95,
        [
            ("圖片生成（Nano Banana）：", "協助產出黑貓法師、幽靈、三隻 Boss 與走廊背景原圖；我自行評估風格一致性後，從早期霓虹風重製為暗夜手繪故事書風，並實作邊緣 Flood-Fill 去背、柔化去白邊與自動裁切。"),
            ("程式／文字生成 AI 協作：", "協助排查 MediaPipe 座標平滑、Canvas 渲染效能與 CSS 版面問題；我理解每一段程式碼邏輯後，親自調整門檻值、重寫碰撞／HUD 鉗制規則，並決定封存不合適的拍貼室功能。"),
            ("獨立完成與驗證：", "資料收集、模型訓練與參數選擇、音訊版權查核、遊戲關卡平衡與實機測試皆由本人執行並驗證。"),
        ],
        size_pt=13, space_after_pt=12, line_spacing=1.25
    )

    # Two required screenshot placeholder boxes
    add_placeholder_box(
        s6, 6.35, 1.62, 6.38, 2.42,
        "【必貼截圖 1】圖片生成工具操作介面完整截圖",
        "請貼上含「Prompt 文字」＋「操作介面內生成小圖／縮圖」的截圖，\n佐證原圖確由特定生圖模型產出（特別注意紅線規定）"
    )
    add_placeholder_box(
        s6, 6.35, 4.25, 6.38, 2.42,
        "【必貼截圖 2】文字／程式生成式 AI 對話介面截圖",
        "請貼上包含「Prompt 提問」與「AI 生成結果」的完整對話畫面，\n搭配左側理解後的修改說明（註二必備，缺漏視同抄襲）"
    )

    set_notes(s6, "重要紅線頁：繳交前請務必將右邊兩個虛線框換成真實操作介面截圖。圖片生成類一定要看得到介面裡的小圖與 Prompt；文字／程式 AI 也要看得到提問與回答。")

    # =========================================================================
    # SLIDE 7 — Development Iterations (Before / After)
    # =========================================================================
    s7 = prs.slides.add_slide(blank)
    add_header_and_footer(s7, "開發迭代與調整歷程（視覺、HUD 與手感）", "依據實機測試回饋，針對閱讀性、遮擋問題與戰鬥節奏進行多輪修正", 7)

    # Header labels
    add_textbox(s7, 0.75, 1.5, 2.5, 0.32, "調整面向", size_pt=12.5, color=GOLD, bold=True)
    add_textbox(s7, 3.45, 1.5, 4.05, 0.32, "Before（原本遇到的問題）", size_pt=12.5, color=TERRACOTTA, bold=True)
    add_textbox(s7, 7.95, 1.5, 4.6, 0.32, "After（實際解法與成果）", size_pt=12.5, color=SAGE, bold=True)

    rows_s7 = [
        ("視覺風格與\n印記閱讀性",
         "早期偏螢光霓虹風，且幽靈與菱形結印框互相重疊，戰鬥中容易看不清要結哪個印。",
         "重製為暖色暗夜故事書美術，移除重疊框改用霧面無框印記（737ecfc / 0f7203b）。"),
        ("Boss 頭頂\n印記防遮擋",
         "Boss 懸浮過高，多段頭頂印記在不同視窗高度下會被頂部 HUD／血條切掉。",
         "調低 Boss 懸浮高度，並新增 minScreenY = 122 安全鉗制，確保印記永遠清晰（a99c59c）。"),
        ("大招畫面與\n過關節奏",
         "子彈時間（ULT_CASTING）時 Boss 血條仍浮在畫面上；擊敗 Boss 後瞬間彈出結算太突兀。",
         "大招期間自動隱藏 Boss 血條（2764ed7）；補上 0.9 秒勝利停頓與柔和淡入（084fbff）。"),
        ("刷怪動線與\n音訊響度",
         "怪物來源較單一且角色浮動；多來源免費 BGM／SFX 原始音量落差極大。",
         "改為 360° 環繞刷怪、黑貓落地奔跑過場，並完成全音軌響度正規化（c60b765）。"),
    ]
    ry = 1.92
    for aspect, before, after in rows_s7:
        add_rect(s7, 0.6, ry, 12.13, 1.08, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
        add_textbox(s7, 0.8, ry + 0.14, 2.35, 0.8, aspect, size_pt=14, color=TEXT_PRIMARY, bold=True, valign=MSO_ANCHOR.MIDDLE)
        add_textbox(s7, 3.45, ry + 0.14, 4.05, 0.8, before, size_pt=12.5, color=TEXT_MUTED, valign=MSO_ANCHOR.MIDDLE, line_spacing=1.22)
        add_textbox(s7, 7.55, ry + 0.34, 0.35, 0.4, "→", size_pt=18, color=GOLD, bold=True, align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE)
        add_textbox(s7, 7.95, ry + 0.14, 4.55, 0.8, after, size_pt=12.5, color=TEXT_PRIMARY, valign=MSO_ANCHOR.MIDDLE, line_spacing=1.22)
        ry += 1.22

    set_notes(s7, "整理四個具體的 Before / After 調整紀錄，括號內皆有對應的 Git commit hash 可追溯，展現完整的開發調整與驗證歷程。")

    # =========================================================================
    # SLIDE 8 — Trial & Error Case: AR / VTuber Photo Booth
    # =========================================================================
    s8 = prs.slides.add_slide(blank)
    add_header_and_footer(s8, "核心試錯案例：通關 AR / VTuber 拍貼室", "完整兩階段原型迭代後，基於品質一致性果斷封存 —「功能多不等於體驗好」", 8)

    phases = [
        ("Iteration 1：真人鏡頭 AR 疊加", CERULEAN,
         "外掛 MediaPipe FaceMesh 追蹤額頭、臉寬與歪頭（含 EMA 平滑），以 Hands 驅動法杖與星光粒子。原以 Canvas 繪製太簡陋，改用 AI 生成 6 張帽子／法杖並實作 Flood-Fill 去背與自動裁切；但真人鏡頭與手繪故事書光影仍嚴重割裂。"),
        ("Iteration 2：全虛擬 VTuber 黑貓替身", TERRACOTTA,
         "隱藏真人鏡頭，改由 FaceMesh 計算頭部擺動、眨眼（Eye Aspect Ratio）與張嘴驅動黑貓頭與帽子，Hands 驅動貓爪握杖。受限於缺乏 Live2D 網格變形與骨骼綁定，剛體旋轉顯生硬，雙模型亦有延遲偏差與生圖 HTTP 429 限制。"),
        ("最終工程取捨與收穫", SAGE,
         "果斷將拍貼室從正式版移除並封存至 archive/photobooth-prototype/（含 11 張素材與完整程式碼），回復乾淨結算畫面；同時保留測試中意外發現的「Boss 血條與大招橫幅重疊」修復。"),
    ]
    py = 1.62
    for heading, col, body in phases:
        add_rect(s8, 0.6, py, 6.75, 1.54, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
        add_textbox(s8, 0.88, py + 0.16, 6.2, 0.34, heading, size_pt=15.5, color=col, bold=True)
        add_textbox(s8, 0.88, py + 0.54, 6.2, 0.86, body, size_pt=12.2, color=TEXT_PRIMARY, line_spacing=1.24)
        py += 1.72

    # Right column: 3 archived assets + takeaway card
    add_rect(s8, 7.65, 1.62, 5.08, 3.65, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
    add_textbox(s8, 7.9, 1.82, 4.6, 0.32, "封存原型素材佐證（Rank S 貓咪大法師零件）", size_pt=13, color=GOLD, bold=True)
    add_picture_fit(s8, ARCHIVE_ASSETS / "pb-cat-head.png", 7.82, 2.28, 1.5, 2.2)
    add_picture_fit(s8, ARCHIVE_ASSETS / "pb-hat-tier3.png", 9.44, 2.28, 1.5, 2.2)
    add_picture_fit(s8, ARCHIVE_ASSETS / "pb-wand-tier3.png", 11.06, 2.28, 1.5, 2.2)
    add_textbox(s8, 7.82, 4.55, 1.5, 0.3, "黑貓頭替身", size_pt=10.5, color=TEXT_MUTED, align=PP_ALIGN.CENTER)
    add_textbox(s8, 9.44, 4.55, 1.5, 0.3, "Rank S 帽子", size_pt=10.5, color=TEXT_MUTED, align=PP_ALIGN.CENTER)
    add_textbox(s8, 11.06, 4.55, 1.5, 0.3, "Rank S 法杖", size_pt=10.5, color=TEXT_MUTED, align=PP_ALIGN.CENTER)
    add_textbox(s8, 7.9, 4.9, 4.6, 0.25, "封存位置：archive/photobooth-prototype/（共 11 張）", size_pt=10, color=TEXT_MUTED, align=PP_ALIGN.CENTER)

    add_rect(s8, 7.65, 5.45, 5.08, 1.15, fill_color=CARD_BG_ALT, border_color=GOLD, border_pt=1.2, rounded=True)
    add_textbox(s8, 7.92, 5.62, 4.55, 0.32, "關鍵反思", size_pt=13.5, color=GOLD, bold=True)
    add_textbox(s8, 7.92, 5.95, 4.55, 0.52, "品質未達基準的附加功能反而會拉低整體完成度；\n未來若重啟應改用 Live2D / VRM 或靜態紀念卡模板。", size_pt=11.5, color=TEXT_PRIMARY, line_spacing=1.22)

    set_notes(s8, "這頁是最能展現反思深度的案例：我們真的做了兩版拍貼室（真人 AR 與 VTuber 黑貓替身），也寫了去背與 EAR 眨眼偵測，最後因為美術與動作未達基準果斷封存，並保留過程中發現的 UI Bug 修復。")

    # =========================================================================
    # SLIDE 9 — Final Results Screenshots (2x2 placeholders)
    # =========================================================================
    s9 = prs.slides.add_slide(blank)
    add_header_and_footer(s9, "最終成果展示（遊戲實機畫面）", "請將以下四個虛線框替換為正式版 magic-cat-defense/index.html 的實機截圖", 9)

    shots = [
        (0.6, 1.62, "【實機截圖 1】主選單畫面", "展示暗夜手繪故事書 UI、標題與開始引導", "1. 完整主選單與關卡／語言切換介面"),
        (6.82, 1.62, "【實機截圖 2】360° 波次結印戰鬥", "露出黑貓站位、湧來幽靈與頭頂霧面印記", "2. 一般波次 360° 刷怪與手勢結印判定"),
        (0.6, 4.25, "【實機截圖 3】Boss 格擋反擊戰", "確認 Boss 血條與頭頂印記未遭頂部 HUD 遮擋", "3. 關底 Boss 戰、多段印記與格擋反擊"),
        (6.82, 4.25, "【實機截圖 4】大招子彈時間／通關結算", "展示畫符咒大招（Boss 血條已隱藏）或淡入結算", "4. 掌心觸發子彈時間畫符咒與 0.9s 過關淡入"),
    ]
    for sx, sy, title_s, hint_s, cap in shots:
        add_placeholder_box(s9, sx, sy, 5.9, 2.1, title_s, hint_s)
        add_textbox(s9, sx + 0.05, sy + 2.14, 5.8, 0.28, cap, size_pt=11, color=TEXT_MUTED, align=PP_ALIGN.CENTER)

    set_notes(s9, "最終成果展示頁：建議在 1080p 瀏覽器全螢幕截取 4 個關鍵畫面，分別對應選單、波次戰鬥、Boss 戰與子彈時間大招／通關結算。")

    # =========================================================================
    # SLIDE 10 — Testing & Stability Matrix
    # =========================================================================
    s10 = prs.slides.add_slide(blank)
    add_header_and_footer(s10, "測試情境與穩定度驗證", "針對不同輸入、錯誤操作、視窗比例與裝置環境進行實測", 10)

    tbl_shape = s10.shapes.add_table(6, 3, Inches(0.6), Inches(1.68), Inches(12.13), Inches(4.85))
    table = tbl_shape.table
    table.columns[0].width = Inches(2.5)
    table.columns[1].width = Inches(4.65)
    table.columns[2].width = Inches(4.98)

    headers = ["測試面向", "測試情境與邊界條件", "實測結果與防護機制"]
    for c_idx, h_text in enumerate(headers):
        set_cell_style(table.cell(0, c_idx), h_text, size_pt=13.5, color=GOLD, bold=True, fill_color=RGBColor(0x23, 0x2A, 0x47))

    test_rows = [
        ("手勢連擊與切換", "連續快速切換 5 種攻擊手勢（POINT / PEACE / OK / THUMB / SHAKA）", "透過信心閾值 0.78 過濾過渡影格，連擊辨識穩定（驗證準確率 99.1%）。"),
        ("誤觸與防禦機制", "故意比錯結印、或於幽靈近身時改比雙拳護盾", "比錯即時觸發音效並歸零當前結印進度；雙拳護盾可成功攔截傷害。"),
        ("大招符咒與拒識", "分別繪製五芒星／沙漏／雙三角／閃電，以及隨意亂畫", "四類符咒可正確觸發對應等級判定；亂畫會歸類為 OTHER 負樣本拒識。"),
        ("視窗比例與 HUD", "於較矮筆電視窗與 1080p 寬螢幕遊玩 Boss 戰與大招", "minScreenY = 122 鉗制確保頭頂印記不撞 HUD；大招期間隱藏 Boss 血條。"),
        ("資源快取與音訊", "更新 JS/CSS 後重新載入，並比較 BGM 與 SFX 音量", "透過 ?v= 版本參數破快取（style.css?v=19）；全音軌已做響度正規化。"),
    ]
    for r_idx, row_vals in enumerate(test_rows, start=1):
        bg_c = CARD_BG if r_idx % 2 == 1 else RGBColor(0x18, 0x1D, 0x33)
        set_cell_style(table.cell(r_idx, 0), row_vals[0], size_pt=12.5, color=TEXT_PRIMARY, bold=True, fill_color=bg_c)
        set_cell_style(table.cell(r_idx, 1), row_vals[1], size_pt=12.5, color=TEXT_MUTED, fill_color=bg_c)
        set_cell_style(table.cell(r_idx, 2), row_vals[2], size_pt=12.5, color=TEXT_PRIMARY, fill_color=bg_c)

    set_table_borders(table)
    set_notes(s10, "用原生表格列出 5 大測試面向，涵蓋正常輸入、錯誤輸入、邊界視窗比例與快取／音訊問題，回應評分標準中「運作是否穩定、有測試不同輸入或情境」。")

    # =========================================================================
    # SLIDE 11 — Reflection, Limitations & Future Work
    # =========================================================================
    s11 = prs.slides.add_slide(blank)
    add_header_and_footer(s11, "專案反思、目前限制與未來改進", "誠實盤點系統邊界，並規劃具體可執行的下一步演進方向", 11)

    cols_s11 = [
        ("設計取捨與收穫", GOLD, [
            ("聚焦核心體驗：", "比起塞入半成品拍貼室，把 3 關戰鬥、Boss 戰與子彈時間大招打磨流暢更有價值。"),
            ("訓練與推論對齊：", "深刻體會特徵前處理一致性的重要，共用光柵化參數讓模型在瀏覽器中表現穩定。"),
            ("版權與工程紀律：", "事前查核音樂 Content ID 並保留 Git 版本紀錄與封存資料，讓專題迭代可追溯。"),
        ]),
        ("目前系統限制", TERRACOTTA, [
            ("環境光線依賴：", "暗光或雜亂背景仍會影響 MediaPipe 骨架偵測穩定度，導致偶發失焦。"),
            ("2D 角色表現上限：", "目前角色與 Boss 採靜態分層貼圖與簡易位移，動態細膩度仍不如骨骼動畫。"),
            ("無鏡頭裝置門檻：", "核心樂趣建立在攝影機體感結印，行動裝置或無鏡頭電腦體驗較受限。"),
        ]),
        ("未來改進方向", SAGE, [
            ("重啟通關拍貼室：", "改用 Live2D / VRM 3D 角色模型，或設計不強綁即時追蹤的靜態魔法紀念卡模板。"),
            ("擴充真實資料集：", "收集更多不同光線、膚色與背景下的手勢及手繪符咒樣本，強化模型泛化能力。"),
            ("玩法與無障礙擴充：", "加入雙人協力模式，並完善滑鼠／觸控替代操作，降低無鏡頭玩家的入門門檻。"),
        ]),
    ]
    cx = 0.6
    for heading, col, bullet_list in cols_s11:
        add_rect(s11, cx, 1.68, 3.84, 4.95, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
        add_textbox(s11, cx + 0.28, 1.98, 3.28, 0.42, heading, size_pt=18, color=col, bold=True)
        add_bullets(s11, cx + 0.28, 2.55, 3.28, 3.7, bullet_list, size_pt=13, space_after_pt=12, line_spacing=1.26)
        cx += 4.145

    set_notes(s11, "三欄式總結反思：左邊談這次學到的工程與設計取捨，中間誠實列出光線依賴與 2D 動畫上限，右邊提出具體的未來改進方案。")

    # =========================================================================
    # SLIDE 12 — Links, AI Declaration & Audio Credits
    # =========================================================================
    s12 = prs.slides.add_slide(blank)
    add_header_and_footer(s12, "連結總覽、AI 聲明與素材授權", "確認所有外部資源皆合法免費商用，且無 YouTube Content ID 風險", 12)

    # Left card: links + AI declaration
    add_rect(s12, 0.6, 1.65, 5.45, 3.15, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
    add_textbox(s12, 0.88, 1.9, 4.9, 0.38, "繳交連結與使用聲明", size_pt=16.5, color=GOLD, bold=True)
    add_bullets(
        s12, 0.88, 2.38, 4.9, 2.25,
        [
            ("YouTube Demo：", "［請貼上 3 分鐘內公開／不公開連結］"),
            ("GitHub Repo：", "［請貼上 Public Repository 連結］"),
            ("正式遊戲入口：", "magic-cat-defense/index.html（請留意勿點到根目錄舊版）"),
            ("生成式 AI 聲明：", "美術原圖使用 Nano Banana，開發過程中亦有使用對話式 AI 輔助除錯；詳情與操作介面截圖已揭露於第 6 頁。"),
        ],
        size_pt=12, space_after_pt=9, line_spacing=1.24
    )

    add_rect(s12, 0.6, 4.98, 5.45, 1.65, fill_color=CARD_BG, border_color=BORDER_SUBTLE, rounded=True)
    add_picture_fit(s12, ASSETS / "boss-soul-warden-v2.png", 0.78, 5.08, 1.45, 1.45)
    add_textbox(s12, 2.4, 5.28, 3.4, 0.4, "感謝聆聽與指教！", size_pt=19, color=TEXT_PRIMARY, bold=True)
    add_textbox(s12, 2.4, 5.75, 3.4, 0.65, "Magic Cat Defense\n歡迎掃描或點擊首頁連結實際遊玩", size_pt=12, color=TEXT_MUTED, line_spacing=1.28)

    # Right: audio credits table
    add_textbox(s12, 6.38, 1.62, 6.35, 0.35, "音訊素材授權清單（摘要自 AUDIO_CREDITS.md）", size_pt=14, color=CERULEAN, bold=True)
    t12_shape = s12.shapes.add_table(5, 3, Inches(6.38), Inches(2.05), Inches(6.35), Inches(4.58))
    t12 = t12_shape.table
    t12.columns[0].width = Inches(1.85)
    t12.columns[1].width = Inches(1.45)
    t12.columns[2].width = Inches(3.05)

    for c_idx, h_text in enumerate(["來源", "數量／用途", "授權與查核狀態"]):
        set_cell_style(t12.cell(0, c_idx), h_text, size_pt=12.5, color=GOLD, bold=True, fill_color=RGBColor(0x23, 0x2A, 0x47))

    credit_rows = [
        ("Pixabay Music", "3 首 BGM\n(主頁/關卡/Boss)", "Pixabay Content License\n免費商用、無 Content ID"),
        ("効果音ラボ\n(Sound Effect Lab)", "12 個核心音效\n(斬殺/結印/大招等)", "免費商用、免強制署名\n皆已下載至本地不直連"),
        ("小森平的免費\n下載音效", "2 個大招音效\n(GOOD / FAILED)", "免費商用、允許剪輯\n皆已下載至本地不直連"),
        ("Web Audio API\n原生合成", "UI 互動音效\n(懸停/確認/返回)", "專案自行合成\n零外部版權風險"),
    ]
    for r_idx, row_vals in enumerate(credit_rows, start=1):
        bg_c = CARD_BG if r_idx % 2 == 1 else RGBColor(0x18, 0x1D, 0x33)
        set_cell_style(t12.cell(r_idx, 0), row_vals[0], size_pt=11.5, color=TEXT_PRIMARY, bold=True, fill_color=bg_c)
        set_cell_style(t12.cell(r_idx, 1), row_vals[1], size_pt=11.5, color=TEXT_MUTED, fill_color=bg_c)
        set_cell_style(t12.cell(r_idx, 2), row_vals[2], size_pt=11.5, color=SAGE if r_idx != 4 else TEXT_PRIMARY, fill_color=bg_c)

    set_table_borders(t12)
    set_notes(s12, "最後一頁彙整所有繳交連結、AI 使用聲明與音訊授權清單（完整出處與網址皆記錄於專案 assets/audio/AUDIO_CREDITS.md）。")

    SUBMISSION_DIR.mkdir(parents=True, exist_ok=True)
    prs.save(str(OUT_PPTX))
    if TMP_COVER_BG.exists():
        TMP_COVER_BG.unlink()
    print(f"Saved: {OUT_PPTX} ({len(prs.slides)} slides)")


if __name__ == "__main__":
    build_deck()
