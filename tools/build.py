"""Build the static story pages and every lookup from the supplied Hebrew editions."""
from collections import defaultdict
from pathlib import Path
import io
import json
import re
import unicodedata

from PIL import Image
import pymupdf as pdf

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
BOOKS = {
    "wild-cats": "103628",
    "tommy-and-tingu": "19917",
    "josephs-coat": "23659",
    "hide-and-seek": "20569",
    "little-sock": "20191",
    "foods-and-colors": "21528",
}


def plain(text):
    return "".join(c for c in unicodedata.normalize("NFKD", text)
                   if not unicodedata.combining(c))


def letters(text):
    return "".join(re.findall(r"[א-ת0-9]", plain(text)))


def load_words():
    words = {}
    for line in (ROOT / "content/words.tsv").read_text().splitlines():
        if line and not line.startswith("#"):
            key, pronunciation, meaning = line.split("\t")
            if key in words or not pronunciation or not meaning:
                raise ValueError(f"Invalid dictionary entry: {key}")
            words[key] = [pronunciation, meaning]
    return words


def read_pages(slug):
    pages = []
    for line in (ROOT / f"content/{slug}.txt").read_text().splitlines():
        if line.startswith("# "):
            if int(line[2:]) != len(pages) + 1:
                raise ValueError(f"Out-of-order page: {slug} {line}")
            pages.append([])
        elif line:
            hebrew, english = line.split("\t")
            pages[-1].append((hebrew, english))
    return pages


def page_glyphs(page, is_cover):
    # Direction and span order are unreliable in these PDFs. Recover reading order
    # from the positions of the base letters, ignoring separately positioned niqqud.
    rows = defaultdict(list)
    flags = pdf.TEXTFLAGS_RAWDICT & ~pdf.TEXT_PRESERVE_IMAGES
    for block in page.get_text("rawdict", flags=flags)["blocks"]:
        for line in block["lines"]:
            for span in line["spans"]:
                if "/" in "".join(c["c"] for c in span["chars"]):
                    continue  # Printed page number.
                for char in span["chars"]:
                    raw = char["c"]
                    # Two embedded Hebrew font glyphs in Joseph's Coat lack a Unicode map.
                    base = letters({"\x8b": "ל", "\x8d": "ך"}.get(raw, raw))
                    if not base:
                        continue
                    box = pdf.Rect(char["bbox"])
                    if is_cover and box.y0 > page.rect.height * .76:
                        continue
                    middle = (box.y0 + box.y1) / 2
                    row = next((y for y in rows if abs(middle - y) < 8), middle)
                    rows[row].append((base, box))
    result = []
    for row in sorted(rows):
        glyphs = sorted(rows[row], key=lambda g: -(g[1].x0 + g[1].x1))
        # Numbers run left-to-right within a Hebrew line.
        i = 0
        while i < len(glyphs):
            end = i + 1
            if glyphs[i][0].isdigit():
                while end < len(glyphs) and glyphs[end][0].isdigit():
                    end += 1
                glyphs[i:end] = reversed(glyphs[i:end])
            for base, box in glyphs[i:end]:
                result.extend((c, box) for c in base)
            i = end
    return result


def percent_box(rect, page):
    return [round(100 * v / dimension, 3) for v, dimension in
            zip((rect.x0, rect.y0, rect.width, rect.height),
                (page.rect.width, page.rect.height) * 2)]


def compile_sentences(slug, page, number, sentences, dictionary, used):
    glyphs = page_glyphs(page, number == 1)
    expected = "".join(letters(hebrew) for hebrew, _ in sentences)
    actual = "".join(char for char, _ in glyphs)
    if actual != expected:
        raise ValueError(f"PDF text mismatch in {slug}, page {number}\nPDF: {actual}\nText: {expected}")
    offset = 0
    groups = []
    for sentence_number, (hebrew, english) in enumerate(sentences, 1):
        words = []
        reading = []
        for text in hebrew.split():
            key = plain(text).strip('״“”".,!:?…')
            options = [f"{slug}/{number}/{sentence_number}/{key}", f"{slug}/{number}/{key}",
                       f"{slug}/{key}", key]
            entry = next((k for k in options if k in dictionary), None)
            if entry is None:
                raise KeyError(f"Missing lookup: {slug} {number} {text} ({key})")
            if entry not in used:
                used[entry] = len(used)
            length = len(letters(text))
            rect = pdf.Rect(glyphs[offset][1])
            for _, box in glyphs[offset:offset + length]:
                rect |= box
            offset += length
            words.append({"text": text, "entry": used[entry], "box": percent_box(rect, page)})
            # Keep the sentence punctuation alongside its prebuilt pronunciation.
            reading.append(plain(text).replace(key, dictionary[entry][0]).replace("״", '"'))
        # A wrapped sentence may occupy several separate clickable rows.
        boxes = []
        for word in words:
            x, y, width, height = word["box"]
            if boxes and abs(boxes[-1][1] - y) < height * .45:
                left, top, w, h = boxes[-1]
                boxes[-1] = [min(left, x), min(top, y),
                             round(max(left + w, x + width) - min(left, x), 3),
                             round(max(top + h, y + height) - min(top, y), 3)]
            else:
                boxes.append([x, y, width, height])
        groups.append({"he": hebrew, "en": english, "reading": " ".join(reading),
                       "words": words, "boxes": boxes})
    return groups


def write_page_image(page, path):
    scale = 1600 / max(page.rect.width, page.rect.height)
    pixmap = page.get_pixmap(matrix=pdf.Matrix(scale, scale), alpha=False)
    image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
    image.save(path, "WEBP", quality=87, method=5)


def save_art(doc, page_index, dest):
    # The first embedded image is the original full-color illustration.
    image_ref = doc[page_index].get_images()[0][0]
    image = Image.open(io.BytesIO(doc.extract_image(image_ref)["image"])).convert("RGB")
    image.thumbnail((1100, 1000), Image.Resampling.LANCZOS)
    image.save(dest, "WEBP", quality=88, method=5)


def main():
    dictionary = load_words()
    used = {}
    books = []
    for slug, source_id in BOOKS.items():
        source, = (ROOT / "PDF").glob(f"{source_id}-*/*.pdf")
        attribution, = source.parent.glob("*.txt")
        citation = attribution.read_text().split("Attribution Text: ")[1].split("\n")[0]
        editor = read_pages(slug)
        out = ASSETS / slug
        out.mkdir(parents=True, exist_ok=True)
        with pdf.open(source) as doc:
            sources = " ".join(" ".join(p.get_text().split()) for p in list(doc)[len(editor):])
            captions = {int(n or 1): desc.strip() for n, desc in re.findall(
                r"(?:Cover page|Page (\d+)):\s*(.{1,450}?),\s*by\s", sources)}
            if f"{len(editor)}/{len(editor)}" not in doc[len(editor)-1].get_text():
                raise ValueError(f"Missing numbered pages in {slug}")
            pages = []
            for number, sentences in enumerate(editor, 1):
                page = doc[number - 1]
                groups = compile_sentences(slug, page, number, sentences, dictionary, used)
                write_page_image(page, out / f"{number}.webp")
                pages.append({"alt": captions.get(number, ""), "sentences": groups})
            preview_index = 1 if slug == "tommy-and-tingu" else 0
            save_art(doc, preview_index, out / "preview.webp")
            if slug == "wild-cats":
                save_art(doc, 1, out / "tiger.webp")
            books.append({
                "slug": slug, "he": editor[0][0][0], "en": editor[0][0][1],
                "size": [round(doc[0].rect.width, 2), round(doc[0].rect.height, 2)],
                "citation": citation, "pdf": source.relative_to(ROOT).as_posix(),
                "attribution": attribution.relative_to(ROOT).as_posix(),
                "source": f"https://storyweaver.org.in/stories/{source.stem}", "pages": pages,
            })
    bundle = {"books": books, "entries": [dictionary[key] for key in used]}
    (ASSETS / "stories.js").write_text("// Built by tools/build.py\nwindow.STORIES = " +
                                      json.dumps(bundle, ensure_ascii=False, separators=(",", ":")) + ";\n")
    print(f"Built {len(books)} stories, {sum(len(b['pages']) for b in books)} pages, "
          f"{len(used)} dictionary entries.")


if __name__ == "__main__":
    main()
