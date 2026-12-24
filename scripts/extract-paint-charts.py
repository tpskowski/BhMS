"""Extract pinned official charts into NON-PRODUCTION review data.

Requires pdfplumber. Downloads are supplied separately; no network or app DB access.
Layout-specific extraction intentionally fails on changed input or unexpected cells.
Run: python scripts/extract-paint-charts.py
"""

import hashlib
import json
import re
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "tmp" / "pdfs"
OUTPUT = ROOT / "catalog" / "paints" / "staging"


def slug(value):
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def record(company, paint_range, name, code, subtype, locator, bbox, kind="paint"):
    return {
        "id": f"paint:{company}:{paint_range}:{code.lower() if code else slug(name)}",
        "companyId": company,
        "rangeId": paint_range,
        "name": name,
        "productCode": code,
        "kind": kind,
        "subtype": subtype,
        "colorHex": None,
        "availability": "unknown",
        "reviewStatus": "extracted",
        "source": {"page": 1, "locator": locator, "bbox": [round(n, 2) for n in bbox]},
    }


def extract_model_color(path):
    with pdfplumber.open(path) as pdf:
        page = pdf.pages[0]
        assert len(pdf.pages) == 2 and abs(page.width - 2483.15) < 0.1
        words = page.extract_words(x_tolerance=1, y_tolerance=1)
        codes = [w for w in words if re.fullmatch(r"70\.\d{3}", w["text"])]
        rows = []
        for word in codes:
            x, y = word["x0"], word["top"]
            # Main chart wraps from the right-hand panel to the left panel.
            # The left panel continues with auxiliaries and Liquid Metal below it.
            if 1665 < x < 2070 and 50 < y < 570:
                position = round((y - 59.8) / 45.93) * 10 + round((x - 1672.4) / 39.37) + 1
            elif 415 < x < 815 and 50 < y < 350:
                position = 121 + round((y - 59.8) / 45.93) * 10 + round((x - 422.36) / 39.37)
            elif 415 < x < 815 and 389 < y < 391:
                position = 191 + round((x - 422.36) / 39.37)
            elif 415 < x < 565 and 443 < y < 446:
                position = 201 + round((x - 422.36) / 39.37)
            else:
                continue
            # English is the line immediately below the product code; Spanish is
            # the next line. Use character coordinates, not whole-page text order.
            chars = [c for c in page.chars if x - 0.2 <= c["x0"] < x + 39.1
                     and y + 6 <= c["top"] < y + 11]
            name = "".join(c["text"] for c in sorted(chars, key=lambda c: c["x0"])).strip()
            assert name and not re.search(r"\d{2}\.\d{3}", name), (word, name)
            subtype = "Metallic" if position >= 195 else "Ink" if position in (193, 194) else "Acrylic"
            rows.append((position, record("vallejo", "model-color", name, word["text"], subtype,
                                        f"chart-position:{position}", (x, y, x + 39.1, y + 13))))
        assert sorted(n for n, _ in rows) == list(range(1, 205)), "Model Color chart positions changed"
        return [item for _, item in sorted(rows)], []


def extract_fanatic(path):
    with pdfplumber.open(path) as pdf:
        page = pdf.pages[0]
        assert len(pdf.pages) == 1 and abs(page.width - 1190.55) < 0.1
        cells = {(r, c): [] for r in range(12) for c in range(18)}
        for word in page.extract_words(x_tolerance=1, y_tolerance=2):
            cx, cy = (word["x0"] + word["x1"]) / 2, (word["top"] + word["bottom"]) / 2
            if not 100 < cy < 719:
                continue
            row = round((cy - 124) / 52.0232)
            col = round((cx - 46.09 - (row % 2) * 31.394) / 62.7873)
            assert (row, col) in cells, word
            cells[row, col].append(word)
        paints, excluded = [], []
        for (row, col), words in cells.items():
            assert words, f"Missing Fanatic cell {row + 1}/{col + 1}"
            # Group nearby baselines, preserving left-to-right words per line.
            lines = []
            for word in sorted(words, key=lambda w: (w["top"], w["x0"])):
                if not lines or abs(word["top"] - lines[-1][0]["top"]) > 2:
                    lines.append([])
                lines[-1].append(word)
            name = " ".join(w["text"] for line in lines for w in sorted(line, key=lambda w: w["x0"]))
            auxiliary = (row == 9 and 8 <= col <= 12) or (row == 11 and col == 17)
            subtype = "Auxiliary" if auxiliary else "Metallic" if row == 10 else "Wash" if row == 11 else "Effect" if row == 9 else "Acrylic"
            bbox = (min(w["x0"] for w in words), min(w["top"] for w in words),
                    max(w["x1"] for w in words), max(w["bottom"] for w in words))
            item = record("army-painter", "warpaints-fanatic", name, None, subtype,
                          f"hex-row:{row + 1};column:{col + 1}", bbox,
                          "auxiliary" if auxiliary else "paint")
            (excluded if auxiliary else paints).append(item)
        assert len(paints) == 210 and len(excluded) == 6
        return paints, excluded


def extract_game_color(path):
    with pdfplumber.open(path) as pdf:
        page = pdf.pages[0]
        assert len(pdf.pages) == 2 and abs(page.width - 2483.15) < 0.1
        words = page.extract_words(x_tolerance=1, y_tolerance=1)
        codes = [w for w in words if re.fullmatch(r"7[23]\.\d{3}", w["text"])]
        rows = []
        for word in codes:
            x, y = word["x0"], word["top"]
            if not ((415 < x < 815 and 45 < y < 200) or (1665 < x < 2070 and 60 < y < 570)):
                continue
            if x < 815:
                subtype = "Wash" if y < 80 else "Fluorescent" if y < 130 else "Effect"
            else:
                subtype = "Ink" if y > 500 else "Metallic" if y > 440 else "Acrylic"
            chars = [c for c in page.chars if x - 0.2 <= c["x0"] < x + 42.9
                     and y + 6 <= c["top"] < y + 11]
            name = "".join(c["text"] for c in sorted(chars, key=lambda c: c["x0"])).strip()
            positions = [w for w in words if re.fullmatch(r"\d{1,3}", w["text"])
                         and x + 25 < w["x0"] < x + 43 and abs(w["top"] - y) < 2]
            assert len(positions) == 1 and name, (word, name, positions)
            position = int(positions[0]["text"])
            rows.append((position, record("vallejo", "game-color", name, word["text"], subtype,
                                        f"chart-position:{position};product-code:{word['text']}", (x, y, x + 42.9, y + 13))))
        # Visually confirmed source erratum: Goblin Green and Sick Green both
        # print position 51; there is no position 80. Never invent a correction.
        expected_positions = sorted([n for n in range(1, 130) if n != 80] + [51])
        assert sorted(n for n, _ in rows) == expected_positions, "Game Color printed positions changed"
        assert {p["productCode"] for n, p in rows if n == 51} == {"72.030", "72.029"}
        return [item for _, item in sorted(rows, key=lambda r: (r[0], r[1]["source"]["bbox"][0]))], []


def extract_metal_color(path):
    with pdfplumber.open(path) as pdf:
        page = pdf.pages[43]
        assert len(pdf.pages) == 224 and abs(page.width - 595.276) < 0.1
        codes = [w for w in page.extract_words() if re.fullmatch(r"77\.\d{3}", w["text"])]
        paints, excluded = [], []
        for word in codes:
            x, y = word["x0"], word["top"]
            chars = [c for c in page.chars if x - 0.2 <= c["x0"] < min(x + 120, page.width)
                     and y + 7 <= c["top"] < y + 12]
            name = "".join(c["text"] for c in sorted(chars, key=lambda c: c["x0"])).split("/")[0].strip()
            auxiliary = word["text"] in ("77.660", "77.657")
            item = record("vallejo", "metal-color", name, word["text"], "Auxiliary" if auxiliary else "Metallic",
                          f"product-code:{word['text']}", (x, y, min(x + 120, page.width), y + 15),
                          "auxiliary" if auxiliary else "paint")
            item["source"]["page"] = 44
            (excluded if auxiliary else paints).append(item)
        assert len(paints) == 17 and len(excluded) == 2
        return paints, excluded


def load_transcription(name, path):
    data = json.loads((ROOT / "catalog/paints/transcriptions" / name).read_text(encoding="utf-8"))
    assert data["sourceSha256"] == hashlib.sha256(path.read_bytes()).hexdigest()
    return data


def extract_air(path):
    data = load_transcription("army-painter-air.json", path)
    with pdfplumber.open(path) as pdf:
        page = pdf.pages[0]
        assert len(pdf.pages) == 1 and abs(page.width - 1190.55) < 0.1
    paints, excluded = [], []
    assert len(data["rows"]) == 9
    for row, text in enumerate(data["rows"]):
        names = text.split("|")
        assert len(names) == (14 if row == 8 else 15)
        for col, name in enumerate(names):
            auxiliary = row == 8 and col >= 6
            subtype = "Auxiliary" if auxiliary else "Fluorescent" if row == 8 else "Metallic" if row == 7 or (row == 6 and col >= 12) else "Acrylic"
            x = 70.5 + 72.43 * col + (72.43 if row == 8 else 36.215 if row % 2 else 0)
            y = 214 + 61.5 * row
            item = record("army-painter", "warpaints-air", name, None, subtype,
                          f"hex-row:{row + 1};column:{col + 1}", (x - 34, y - 37, x + 34, y + 37),
                          "auxiliary" if auxiliary else "paint")
            (excluded if auxiliary else paints).append(item)
    assert len(paints) == 126 and len(excluded) == 8
    return paints, excluded


def extract_citadel(path):
    data = load_transcription("citadel.json", path)
    with pdfplumber.open(path) as pdf:
        assert len(pdf.pages) == 42
        assert all(abs(pdf.pages[i].width - 1232.55) < 0.1 for i in (21, 22))
    paints, excluded = [], []
    auxiliaries = {"Stormshield", "Ardcoat", "Lahmian Medium", "Contrast Medium"}
    for panel in data["panels"]:
        for row, text in enumerate(panel["rows"]):
            for col, name in enumerate(text.split("|")):
                x, y = panel["x"] + col * panel["dx"], panel["y"] + row * panel["dy"]
                auxiliary = name in auxiliaries
                item = record("games-workshop", "citadel-colour", name, None,
                              "Auxiliary" if auxiliary else panel["subtype"],
                              f"{panel['subtype'].lower()}-row:{row + 1};column:{col + 1}",
                              (x, y, x + 59, y + 30), "auxiliary" if auxiliary else "paint")
                item["id"] = f"paint:games-workshop:citadel-colour:{panel['subtype'].lower()}-{slug(name)}"
                item["source"]["page"] = panel["page"]
                (excluded if auxiliary else paints).append(item)
    assert len(paints) == 271 and len(excluded) == 4
    return paints, excluded


def extract_pro_acryl(path):
    with pdfplumber.open(path) as pdf:
        assert len(pdf.pages) == 1 and pdf.pages[0].width == 1080 and pdf.pages[0].height == 4320
        # Outlined labels have the same text drawn twice at near-identical positions.
        page = pdf.pages[0].dedupe_chars(tolerance=1, extra_attrs=())
        labels = page.filter(lambda obj: obj.get("object_type") == "char" and obj.get("size", 0) < 35)
        words = page.extract_words(x_tolerance=1, y_tolerance=2)
        codes = [w for w in words if re.fullmatch(r"(\d{3}|S\d{2}|F\d{2}|AMP-\d{3})", w["text"])
                 and (w["top"] < 2600 or 3800 < w["top"] < 3900)]
        paints, excluded = [], []
        for code in codes:
            x, y = (code["x0"] + code["x1"]) / 2, code["top"]
            bbox = (max(x - 57, 0), y - 100, min(x + 57, 1080), y - 5)
            name = " ".join(labels.crop(bbox).extract_text(x_tolerance=1, y_tolerance=2).split())
            auxiliary = code["text"] == "033"
            section = "Standard Colors" if y < 1000 else "Metallics" if y < 1200 else "Transparents" if y < 1400 else "Signature Series" if y < 2100 else "AMP Colors" if y < 2400 else "Fluorescents" if y < 2600 else "Washes"
            subtype = "Auxiliary" if auxiliary else "Metallic" if section == "Metallics" else "Transparent" if section == "Transparents" else "Fluorescent" if section == "Fluorescents" else "Wash" if "Wash" in name else "Unspecified" if section in ("Signature Series", "AMP Colors") else "Acrylic"
            # These three swatches carry the visible M marker outside the metallic panel.
            if code["text"] in ("S24", "S42", "AMP-010"):
                subtype = "Metallic"
            item = record("monument-hobbies", "pro-acryl", name, code["text"], subtype,
                          f"{slug(section)};product-code:{code['text']}", (bbox[0], bbox[1], bbox[2], y + 10),
                          "auxiliary" if auxiliary else "paint")
            item["sourceSection"] = section
            (excluded if auxiliary else paints).append(item)
        assert len(paints) == 144 and len(excluded) == 1
        return paints, excluded


def extract_two_thin_coats(path):
    with pdfplumber.open(path) as pdf:
        assert len(pdf.pages) == 2
        page = pdf.pages[1]
        assert abs(page.width - 756.85) < 0.1 and abs(page.height - 1190.55) < 0.1
        # Read only each cell's header, never the other-brand comparison lines.
        chars = [c for c in page.chars if "BebasNeue" in c["fontname"] and 6.7 < c["size"] < 7.3]
        paints, excluded, unresolved = [], [], []
        for row in range(30):
            for col in range(6):
                x, y = 45.15 + col * 124.77, 88.22 + row * 34.016
                selected = [c for c in chars if x - 2 < c["x0"] < x + 80 and abs(c["top"] - y) < 2]
                name = "".join(c["text"] for c in sorted(selected, key=lambda c: c["x0"])).strip()
                if (row, col) == (14, 2):
                    # The visible heading is ARES FLESH; hidden Bard Skin text is
                    # also present in the PDF at this location. Verified in render.
                    name = "Ares Flesh"
                name = re.sub(r"'S\b", "'s", name.title())
                assert name and "(" not in name and "N/A" not in name, (row, col, name)
                auxiliary = row == 22 and col >= 4
                subtype = "Auxiliary" if auxiliary else "Metallic" if row >= 26 else "Glaze" if row == 23 else "Wash" if row in (21, 22) or (row == 20 and col >= 3) else "Acrylic"
                item = record("two-thin-coats", "two-thin-coats", name, None, subtype,
                              f"comparison-header-row:{row + 1};column:{col + 1}",
                              (x - 2, y - 2, x + 80, y + 10), "auxiliary" if auxiliary else "paint")
                item["source"]["page"] = 2
                if row < 20 or (row == 20 and col < 3):
                    item["sourceRole"] = ("Shadow", "Midtone", "Highlight")[col % 3]
                elif row in (24, 25):
                    item["sourceRole"] = "Brights"
                if (row, col) in ((26, 0), (27, 5)):
                    assert name == "Overlord Brass"
                    item["id"] += f"-unresolved-row-{row + 1}-column-{col + 1}"
                    item["reviewStatus"] = "needs-review"
                    item["reviewIssues"] = ["Two different swatches print Overlord Brass. Resolve against primary product listings and the colour wheel before assigning identity; do not import either automatically."]
                    unresolved.append(item)
                else:
                    (excluded if auxiliary else paints).append(item)
        assert len(paints) == 176 and len(excluded) == 2 and len(unresolved) == 2
        return paints, excluded, unresolved


def main():
    if not __debug__:
        raise RuntimeError("Run without -O: extraction requires all assertions enabled")
    manifest = json.loads((ROOT / "catalog/paints/sources.json").read_text(encoding="utf-8"))
    sources = {s["id"]: s for s in manifest["sources"]}
    jobs = [
        ("vallejo-model-color-cc329-r00", "model-color.pdf", extract_model_color),
        ("army-painter-fanatic-poster", "fanatic.pdf", extract_fanatic),
        ("vallejo-game-color-cc266-2025", "game-color.pdf", extract_game_color),
        ("vallejo-metal-color-catalog-2026", "vallejo-2026.pdf", extract_metal_color),
        ("monument-pro-acryl-list", "pro-acryl.pdf", extract_pro_acryl),
        ("gw-citadel-gift-guide-2025", "citadel.pdf", extract_citadel),
        ("two-thin-coats-180-v6", "two-thin-coats.pdf", extract_two_thin_coats),
        ("army-painter-air-poster", "air.pdf", extract_air),
    ]
    prepared = []
    for source_id, filename, extractor in jobs:
        path = INPUT / filename
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        assert digest == sources[source_id]["sha256"], f"Changed source PDF: {filename}; inspect before updating pin"
        result = extractor(path)
        paints, excluded = result[:2]
        unresolved = result[2] if len(result) == 3 else []
        assert len({p["id"] for p in paints + excluded + unresolved}) == len(paints + excluded + unresolved)
        for paint in paints + excluded + unresolved:
            paint["source"]["id"] = source_id
        prepared.append((source_id, {"schemaVersion": 1, "status": "staging-only", "sourceId": source_id,
                                     "sourceSha256": digest, "paints": paints, "excludedAuxiliaries": excluded}))
        if unresolved:
            prepared[-1][1]["unresolvedEntries"] = unresolved
    # Validate all inputs before replacing any generated staging file.
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for source_id, data in prepared:
        (OUTPUT / f"{source_id}.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
        print(f"{source_id}: {len(data['paints'])} paints, {len(data['excludedAuxiliaries'])} separate auxiliaries, {len(data.get('unresolvedEntries', []))} unresolved entries")


if __name__ == "__main__":
    main()
