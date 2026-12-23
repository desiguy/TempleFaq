#!/usr/bin/env python3
"""
Convert a Temple FAQ Excel workbook (.xlsx) into public faqs.json.

Zero external dependencies required (uses Python's built-in zipfile + ElementTree).
Internal columns ("Internal Guidance / Follow-up", "Review Status") are excluded
so staff-only notes are never published in the public chat widget.

Usage:
    python convert_excel_to_json.py path/to/temple_faqs.xlsx
    python convert_excel_to_json.py path/to/temple_faqs.xlsx faqs.json
"""

from __future__ import annotations

import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

NS = {
    "main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
}

STOPWORDS = {
    "a", "an", "and", "are", "at", "be", "can", "do", "does", "for", "from",
    "how", "i", "in", "is", "it", "may", "my", "of", "on", "or", "should",
    "temple", "the", "this", "to", "what", "when", "where", "why", "will",
    "with", "you", "your",
}


def col_letters_to_index(cell_ref: str) -> int:
    letters = "".join(ch for ch in cell_ref if ch.isalpha()).upper()
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def read_xlsx_rows(xlsx_path: Path) -> list[list[str]]:
    with zipfile.ZipFile(xlsx_path, "r") as zf:
        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            sst_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in sst_root.findall("main:si", NS):
                parts = [t.text or "" for t in si.findall(".//main:t", NS)]
                shared_strings.append("".join(parts))

        sheet_path = "xl/worksheets/sheet1.xml"
        if sheet_path not in zf.namelist():
            sheet_candidates = sorted(
                n for n in zf.namelist() if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")
            )
            if not sheet_candidates:
                raise ValueError("No worksheet XML found inside the .xlsx archive.")
            sheet_path = sheet_candidates[0]

        sheet_root = ET.fromstring(zf.read(sheet_path))
        rows: list[list[str]] = []

        for row_el in sheet_root.findall(".//main:sheetData/main:row", NS):
            row_map: dict[int, str] = {}
            max_col = -1

            for cell in row_el.findall("main:c", NS):
                ref = cell.attrib.get("r", "")
                col_idx = col_letters_to_index(ref) if ref else (max_col + 1)
                cell_type = cell.attrib.get("t", "")

                value = ""
                if cell_type == "s":
                    v_el = cell.find("main:v", NS)
                    if v_el is not None and v_el.text is not None:
                        s_idx = int(v_el.text)
                        value = shared_strings[s_idx] if s_idx < len(shared_strings) else ""
                elif cell_type == "inlineStr":
                    parts = [t.text or "" for t in cell.findall(".//main:t", NS)]
                    value = "".join(parts)
                else:
                    v_el = cell.find("main:v", NS)
                    if v_el is not None and v_el.text is not None:
                        value = v_el.text

                row_map[col_idx] = value.strip()
                if col_idx > max_col:
                    max_col = col_idx

            if max_col >= 0:
                row_vals = [row_map.get(i, "") for i in range(max_col + 1)]
                if any(v for v in row_vals):
                    rows.append(row_vals)

        return rows


def extract_auto_keywords(category: str, question: str) -> list[str]:
    raw_words = re.findall(r"[a-z0-9]+", f"{category} {question}".lower())
    seen: set[str] = set()
    keywords: list[str] = []
    for word in raw_words:
        if (len(word) >= 3 or word.isdigit()) and word not in STOPWORDS and word not in seen:
            seen.add(word)
            keywords.append(word)
    return keywords


def find_header_indices(headers: list[str]) -> dict[str, int]:
    norm = [h.strip().lower() for h in headers]

    def match_col(candidates: tuple[str, ...], fallback: int) -> int:
        for i, h in enumerate(norm):
            if any(c in h for c in candidates):
                return i
        return fallback

    return {
        "id": match_col(("#", "id", "no"), 0),
        "category": match_col(("category", "topic", "section"), 1),
        "question": match_col(("question", "faq"), 2),
        "answer": match_col(("suggested answer", "answer", "response"), 3),
    }


def load_existing_json(out_path: Path) -> tuple[dict, dict[str, list[str]]]:
    default_meta = {
        "title": "Temple Devotee FAQ Assistant",
        "subtitle": "Quick answers for darshan, pujas, priest services, facilities, and more",
        "contactPhone": "703-594-1219",
        "contactEmail": "facilities@svlotustemple.org",
    }
    if not out_path.exists():
        return default_meta, {}

    try:
        existing = json.loads(out_path.read_text(encoding="utf-8"))
        meta = {**default_meta, **existing.get("meta", {})}
        kw_by_question: dict[str, list[str]] = {}
        for item in existing.get("faqs", []):
            q_key = item.get("question", "").strip().lower()
            if q_key and isinstance(item.get("keywords"), list):
                kw_by_question[q_key] = item["keywords"]
        return meta, kw_by_question
    except Exception:
        return default_meta, {}


def convert_excel_to_json(xlsx_path: Path, out_path: Path) -> int:
    rows = read_xlsx_rows(xlsx_path)
    if len(rows) < 2:
        raise ValueError("Spreadsheet must have a header row and at least one FAQ row.")

    col = find_header_indices(rows[0])
    meta, existing_keywords = load_existing_json(out_path)

    faqs = []
    for row_num, row in enumerate(rows[1:], start=1):
        def get_cell(idx: int) -> str:
            return row[idx].strip() if idx < len(row) else ""

        question = get_cell(col["question"])
        answer = get_cell(col["answer"])
        if not question or not answer:
            continue

        category = get_cell(col["category"]) or "General"
        raw_id = get_cell(col["id"])
        try:
            faq_id = int(float(raw_id)) if raw_id else row_num
        except ValueError:
            faq_id = row_num

        preserved_kw = existing_keywords.get(question.lower())
        keywords = preserved_kw if preserved_kw else extract_auto_keywords(category, question)

        faqs.append(
            {
                "id": faq_id,
                "category": category,
                "question": question,
                "answer": answer,
                "keywords": keywords,
            }
        )

    meta["source"] = f"Converted from {xlsx_path.name} ({len(faqs)} public FAQs; internal staff notes excluded)"
    payload = {"meta": meta, "faqs": faqs}

    out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return len(faqs)


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python convert_excel_to_json.py <input.xlsx> [output.json]", file=sys.stderr)
        return 1

    xlsx_path = Path(sys.argv[1])
    out_path = Path(sys.argv[2]) if len(sys.argv) >= 3 else Path("faqs.json")

    if not xlsx_path.exists():
        print(f"Error: file not found: {xlsx_path}", file=sys.stderr)
        return 1

    count = convert_excel_to_json(xlsx_path, out_path)
    print(f"Successfully wrote {count} public FAQs to {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
