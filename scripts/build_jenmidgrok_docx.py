from __future__ import annotations

import re
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


SOURCE = Path("/Users/jenniferleighwest/Desktop/JENMIDGROK_ROOM_FILM_PROMPTS.md")
OUTPUT = Path("/Users/jenniferleighwest/Desktop/JENMIDGROK_ROOM_FILM_PROMPTS.docx")


def set_cell_shading(paragraph, fill: str) -> None:
    properties = paragraph._p.get_or_add_pPr()
    shading = OxmlElement("w:shd")
    shading.set(qn("w:fill"), fill)
    properties.append(shading)


def keep_with_next(paragraph) -> None:
    paragraph.paragraph_format.keep_with_next = True


def add_inline_runs(paragraph, text: str) -> None:
    position = 0
    for match in re.finditer(r"\*\*(.+?)\*\*|`([^`]+)`", text):
        if match.start() > position:
            paragraph.add_run(text[position : match.start()])
        if match.group(1) is not None:
            run = paragraph.add_run(match.group(1))
            run.bold = True
        else:
            run = paragraph.add_run(match.group(2))
            run.font.name = "Times New Roman"
            run.font.color.rgb = RGBColor(90, 60, 35)
        position = match.end()
    if position < len(text):
        paragraph.add_run(text[position:])


def add_page_number(section) -> None:
    paragraph = section.footer.paragraphs[0]
    paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT
    run = paragraph.add_run("JENMIDGROK room-film packet")
    run.font.name = "Times New Roman"
    run.font.size = Pt(9)
    tab = OxmlElement("w:ptab")
    for attribute, value in (("alignment", "right"), ("relativeTo", "margin"), ("leader", "none")):
        tab.set(qn("w:" + attribute), value)
    paragraph.add_run()._r.append(tab)
    field = OxmlElement("w:fldSimple")
    field.set(qn("w:instr"), "PAGE")
    paragraph._p.append(field)


def build() -> None:
    lines = SOURCE.read_text(encoding="utf-8").splitlines()
    document = Document()
    section = document.sections[0]
    section.top_margin = Inches(0.78)
    section.bottom_margin = Inches(0.72)
    section.left_margin = Inches(0.82)
    section.right_margin = Inches(0.82)

    styles = document.styles
    normal = styles["Normal"]
    normal.font.name = "Times New Roman"
    normal.font.size = Pt(11.5)
    normal.paragraph_format.line_spacing = 1.08
    normal.paragraph_format.space_after = Pt(5)
    for style_name, size in (("Title", 18), ("Heading 1", 15), ("Heading 2", 13)):
        style = styles[style_name]
        style.font.name = "Times New Roman"
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor(32, 25, 20)
        style.paragraph_format.keep_with_next = True
        style.paragraph_format.space_before = Pt(10 if style_name != "Title" else 0)
        style.paragraph_format.space_after = Pt(5)
    for border in styles["Title"].element.xpath("./w:pPr/w:pBdr/w:bottom"):
        border.set(qn("w:val"), "nil")

    in_code = False
    first_title = True
    for raw in lines:
        if raw.startswith("```"):
            in_code = not in_code
            continue
        if raw.strip() == "---":
            continue
        if not raw.strip():
            continue
        if in_code:
            paragraph = document.add_paragraph()
            paragraph.paragraph_format.left_indent = Inches(0.18)
            paragraph.paragraph_format.right_indent = Inches(0.18)
            paragraph.paragraph_format.space_before = Pt(3)
            paragraph.paragraph_format.space_after = Pt(7)
            paragraph.paragraph_format.line_spacing = 1.02
            set_cell_shading(paragraph, "F3EFE8")
            run = paragraph.add_run(raw)
            run.font.name = "Times New Roman"
            run.font.size = Pt(10.5)
            continue
        if raw.startswith("# "):
            title_text = raw[2:]
            if first_title:
                paragraph = document.add_paragraph(title_text, style="Title")
                paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
                first_title = False
            else:
                document.add_paragraph(title_text, style="Heading 1")
            continue
        if raw.startswith("## "):
            document.add_paragraph(raw[3:], style="Heading 2")
            continue
        if raw.startswith("- "):
            paragraph = document.add_paragraph(style="List Bullet")
            paragraph.paragraph_format.left_indent = Inches(0.28)
            paragraph.paragraph_format.first_line_indent = Inches(-0.16)
            paragraph.paragraph_format.space_after = Pt(3)
            add_inline_runs(paragraph, raw[2:])
            continue
        paragraph = document.add_paragraph()
        add_inline_runs(paragraph, raw)
        if raw.startswith(("Backend truth:", "State path:", "Evidence shown:", "Evidence rule:", "Save as:", "Reject only if:")):
            paragraph.paragraph_format.keep_with_next = True

    document.core_properties.title = "JENMIDGROK Living Ancestral Forge Room-Film Packet"
    document.core_properties.subject = "Midjourney hero-plate and Grok stop-motion prompts"
    document.core_properties.author = "Jennifer Leigh West"
    add_page_number(section)
    document.save(OUTPUT)


if __name__ == "__main__":
    build()
