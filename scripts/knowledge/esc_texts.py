"""Read the Council of State's own collections of Supreme Administrative Court principles (PDF) into text, page by page.

esc_texts.py <library root>     needs PyMuPDF; writes esc/<file>.json (each page's lines as [typeface, size, text])
                                and esc-rulings.json (one record per ruling, only the parts whose words are sound)

The files were made from Word. In several of them a joined pair or triple of letters is one glyph whose letters are
stored last letter first, and the pieces of one printed line are stored out of order. Each line is therefore rebuilt
from where its glyphs sit on the page: right to left, the letters of one glyph restored to reading order, numbers kept
left to right. Nothing is guessed: where the text layer itself is wrong (a typeface whose letters are mapped to other letters) the
words stop being words, and that typeface or paragraph is left out. The measure is the share of words the library
has never seen, taken against the statutes and the rulings already held.
"""

import json
import re
import sqlite3
import sys
import unicodedata
from collections import Counter
from pathlib import Path

import pymupdf

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "cassation"))
from rag_words import normalize

LTR = re.compile(r"[0-9A-Za-z٠-٩]+(?:[.,][0-9٠-٩]+)*")  # 21/12/1996 is printed 1996/12/21 and read from the right


GAP = "\ufffd"  # stands where a letter of the page could not be read from the file


def letter(c):
    return "ء" <= c <= "ي"


def units(span):
    """One unit per glyph: (right edge, left edge, text)."""
    found, held = [], []
    for ch in span["chars"]:
        c, (x0, _, x1, _) = ch["c"], ch["bbox"]
        if letter(c) and x1 - x0 < 0.05:
            held.append(c)  # an earlier letter of the glyph that follows
        elif held and letter(c):
            found.append([x1, x0, c + "".join(reversed(held))])
            held = []
        elif unicodedata.category(c) == "Mn" and found:
            found[-1][2] += c
        else:
            found += [[x1, x0, h] for h in held] + [[x1, x0, c]]
            held = []
    return found + [[span["bbox"][0], span["bbox"][0], h] for h in held]


def spans(page):
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            for span in line["spans"]:
                if span["chars"]:
                    yield span, (span["font"], round(span["size"], 1))


def spaces(doc):
    """The widths a real space has in each typeface. A glyph the file maps to a space by mistake has another width."""
    seen = {}
    for page in doc:
        for span, face in spans(page):
            seen.setdefault(face, Counter()).update(round(c["bbox"][2] - c["bbox"][0], 1) for c in span["chars"] if c["c"] == " ")
    return {face: {w for w, n in widths.items() if n >= 0.08 * sum(widths.values())} for face, widths in seen.items()}


def lines(page, usual):
    rows = [(round((span["bbox"][1] + span["bbox"][3]) / 2, 1), span["bbox"][3] - span["bbox"][1], [[*u, face] for u in units(span)]) for span, face in spans(page)]
    rows.sort(key=lambda r: r[0])
    out, group, base = [], [], None
    for mid, height, found in rows:
        if base is not None and abs(mid - base) > max(3.0, height * 0.45):
            out.append(group)
            group = []
        base = mid if not group else base
        group += found
    out.append(group)
    for group in out:
        # A raised small number is the technical office's footnote mark, not the court's text.
        tall = max((u[3][1] for u in group), default=0)
        group = [u for u in group if u[3][1] >= 0.72 * tall or u[2] not in "()0123456789"]
        group.sort(key=lambda u: (-u[0], -u[1]))
        ink = [i for i, u in enumerate(group) if u[2].strip()]
        text = []
        for i, u in enumerate(group):
            before, after = [j for j in ink if j < i], [j for j in ink if j > i]
            if u[2].strip() or not before or not after:
                text.append(u[2])
            elif group[before[-1]][1] - group[after[0]][0] < 1.5:
                continue  # a space with no gap on the page around it
            elif any(abs(u[0] - u[1] - w) < 0.15 for w in usual.get(u[3], ())):
                text.append(" ")
            else:
                text.append(GAP)  # a gap as wide as a letter where the file stores a space: a glyph mapped wrongly
        text = LTR.sub(lambda m: m[0][::-1], "".join(text))  # numbers were collected right to left
        text = " ".join(unicodedata.normalize("NFKC", text).split())
        text = re.sub(" (?=[\u064b-\u0652])", "", text)  # a vowel mark belongs to the letter before it
        if text:
            faces = Counter(u[3] for u in group for _ in u[2].strip())
            yield [*max(faces, key=faces.get), text]  # typeface and size of most of the line, then the line


MONTHS = "يناير فبراير مارس إبريل مايو يونيه يوليه أغسطس سبتمبر أكتوبر نوفمبر ديسمبر".split()
SPELL = {"ابريل": 4, "أبريل": 4, "يونيو": 6, "يوليو": 7}
DAY = re.compile(r"جلسة (\d{1,2}) من (\S+) سنة (\d{4})")
HEAD = re.compile(r"^(?:في )?الطع[ء-ي]{0,3} (?:ر ?قم|رقما|أرقام) (\d+)(.{0,80}?)لسنة (\d{1,2}) (?:القضائية|ق)")  # several appeals joined: the first names the ruling
END = re.compile(r"[.:؛؟!]\s*[\"”»)]*\s*(?:\(\d\))?\s*$")
ITEM = re.compile(r"^(?:\([أ-ي]\)|[-–] |و?(?:من )?حيث |ثانيا|ثالثا|أولا|فلهذه الأسباب)")
SOURCE = "المكتب الفني لمجلس الدولة"
DISTRUST, REFUSE = 0.05, 0.05  # share of unseen words above which a typeface of a file, or one paragraph, is left out


def vocabulary(root):
    """Every word the library already holds at least twice, in normalized spelling."""
    seen = Counter()
    for name, query in (("rulings.db", "select body from passage where readable=1 and support<>?"), ("statutes.db", "select body from article where ?<>''")):
        db = sqlite3.connect((root / name).resolve().as_uri() + "?mode=ro", uri=True)
        for (body,) in db.execute(query, (SOURCE,)):
            seen.update(re.findall("[ء-ي]+", normalize(body)))
        db.close()
    return {w for w, n in seen.items() if n >= 2}


def unseen(text, known):
    words = [w for w in re.findall("[ء-ي]+", normalize(text)) if len(w) >= 3]
    return len(words), sum(w not in known for w in words)


def paragraphs(rows):
    out, held = [], ""
    for text in rows:
        if held and ITEM.search(text):
            out.append(held)
            held = ""
        held = (held + " " + text).strip()
        if END.search(text):
            out.append(held)
            held = ""
    return out + ([held] if held else [])


def rulings(pages, known, row):
    """One record per ruling of a file. Running heads, page numbers, the bench and the office's footnotes are left out."""
    sizes, total, bad = Counter(), Counter(), Counter()
    for page in pages:
        for face, size, text in page:
            sizes[size] += len(text)
            n, b = unseen(text, known)
            total[face, size] += n
            bad[face, size] += b
    body = max(sizes, key=sizes.get)
    sound = {k for k in total if total[k] < 200 or bad[k] / total[k] <= DISTRUST}
    if max(total, key=total.get) not in sound:
        return  # the typeface of the rulings themselves is wrong in this file: it has to be read from the page images
    found, now, day, closing = [], None, "", False
    for at, page in enumerate(pages, 1):
        for face, size, text in page:
            if re.fullmatch(r"[\d٠-٩ ]+", text):
                continue
            m = DAY.search(text)
            if m and len(text) < 60:
                month = SPELL.get(m[2]) or (MONTHS.index(m[2]) + 1 if m[2] in MONTHS else 0)
                day = f"{m[3]}-{month:02}-{int(m[1]):02}" if month else ""
                continue
            text = text.replace("ـ", "")
            m = HEAD.match(text)
            if m and len(text) < 110:
                now = {"number": int(m[1]), "year": int(m[3]), "day": day, "page": at, "head": text, "principle": "", "part": "bench", "notes": [], "steps": [], "court": []}
                found.append(now)
                closing = False
                continue
            if not now:
                continue
            if re.fullmatch(r"\(\d{1,3}\)", text):
                continue
            name = re.sub(r"[\s:\"”“]", "", text)
            if name in ("المبادئالمستخلصة", "الإجراءات", "المحكمة") and len(text) < 26:
                part = {"المبادئالمستخلصة": "notes", "الإجراءات": "steps", "المحكمة": "court"}[name]
                if part == "notes" and now["part"] != "bench":
                    now = None  # another ruling began under a heading that was not recognised: none of it is taken
                else:
                    now["part"] = part
                continue
            if now["part"] == "done":
                continue
            if now["part"] == "bench":
                if re.fullmatch(r"\((?:ال)?دائرة [^()]{3,40}\)", text):
                    now["circuit"] = text.strip("()")
                continue
            if size < body - 0.5 or (face, size) not in sound:
                continue  # a footnote of the technical office, or a typeface whose letters are wrong in this file
            now[now["part"]].append(text)
            closing = closing or (now["part"] == "court" and text.startswith("حكمت المحكمة"))
            if closing and END.search(text):
                now["part"], closing = "done", False  # what follows the operative part belongs to the next ruling
    for r in found:
        parts = {}
        for part in ("notes", "steps", "court"):
            kept = []
            for para in paragraphs(r[part]):
                n, b = unseen(para, known)
                if GAP not in para and (b == 0 or (n >= 8 and b / n <= REFUSE)):
                    kept.append(para)
            parts[part] = kept
        if not "1955" < r["day"] < "2030" or sum(map(len, parts["court"])) < 400:
            continue
        text = "\n".join([r["head"], f"({r.get('circuit', '')})", *parts["notes"], "الإجراءات", *parts["steps"], "المحكمة", *parts["court"]])
        yield {"number": r["number"], "year": r["year"], "day": r["day"], "text": text, "url": f"{row['url']}#page={r['page']}", "title": f"{row['title']}، ص {r['page']}"}


if __name__ == "__main__":
    root = Path(sys.argv[1])
    known, out = vocabulary(root), []
    for row in json.loads((root / "esc-list.json").read_text()):
        if "file" not in row or not (root / "esc" / row["file"]).exists():
            continue
        store = (root / "esc" / row["file"]).with_suffix(".json")
        if not store.exists():
            doc = pymupdf.open(root / "esc" / row["file"])
            usual = spaces(doc)
            store.write_text(json.dumps([list(lines(page, usual)) for page in doc], ensure_ascii=False), encoding="utf-8")
        made = list(rulings(json.loads(store.read_text()), known, row))
        out += made
        print(row["file"], "rulings", len(made), "characters", sum(len(r["text"]) for r in made), flush=True)
    (root / "esc-rulings.json").write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding="utf-8")
