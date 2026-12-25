"""Publish a review desk and complete trace ledger while preserving the original library."""

import json
import sqlite3
import sys
from pathlib import Path

import principle_rules as rules
from export import save
from export3 import TRUST, TYPES
from wave_report import readonly

SHORT = (rules.CONFIRMED, rules.OFFICIAL)
NOTES = {
    100: "الفكرة مختصرة جدًا. يمكن أن تفيد في البحث، وسياق الطعن مهم لتحديد حدودها.",
    138: "الملخص يتعلق بدفع محدد ونص ضريبي تاريخي. لا يصح تعميمه على كل دفاع.",
    756: "صياغة محددة عن إنكار التوقيع بالختم. مصدرها الملخص الرسمي ولا تتوافر هنا مقابلة بالأسباب.",
    3048: "تطبيق مرتبط بالأساس الذي استند إليه الحكم في دعوى بعينها. له نسخة أخرى في مصدر مختلف.",
    3075: "وجدت العبارة ضمن أسباب المنشور نفسه. تطابق داخلي دون مقابلة نص الحكم بنسخة مستقلة.",
    6785: "المقطع موجود في الأسباب. الفقرة التالية تناقش رابطة السببية، فلا يختزل المقطع كل ما ناقشته المحكمة.",
    11151: "ورد هذا النص في منشورين للجلسة نفسها. احتُفظ بالمرجعين مع اختيار ٣٠٤٨ للعد.",
    12483: "يبدأ بعرض ما تمسك به الطاعنان، ثم يورد تقييمًا لرد المحكمة عليه. لا يُنسب كلام الخصم وحده للمحكمة.",
    22125: "وجدت صياغة الموسوعة في فقرة الأسباب المنشورة للطعن نفسه. يتصل المقطع بالاستدلال من الظروف والقرائن.",
    41103: "المعنى حاضر في الأسباب، لكن البداية في الموسوعة مختلفة عن سياقها في المنشور. أُبقيت خارج المطابقة اللفظية.",
    61000: "الحرف المنفرد بعد النقطة هو بداية عنوان المحكمة. توقف النص المنقح عند النقطة دون المساس بالأصل.",
    91103: "العنوان ينسب استخلاص صورة الواقعة لمحكمة النقض بينما يرد في الأسباب لفظ محكمة الموضوع. عُزل العنوان ولم يُستبدل بنص مؤلف.",
    91106: "موجز موضوعي بقائمة عناوين عن قصد القتل. يتضمن المنشور نفسه تفصيلًا لاحقًا في الأسباب.",
    102339: "ملخص طويل يجمع بين عرض وتفصيل وإحالات أخرى. يحتاج تقسيمًا قبل نسبة قاعدة واحدة إليه.",
}
REASONS = {
    rules.RULE: "فيه تعبير يفيد العموم. يحتاج ربطًا بموضعه في الأسباب.",
    rules.OFFICIAL: "عُثر على المقطع في الملخص الرسمي المحفوظ، مع مؤشرات لغوية على العموم.",
    rules.CONFIRMED: "تطابقت الصياغة في الجزء التالي لعنوان المحكمة بعد توحيد الكتابة والمسافات.",
    rules.CHECK: "لم تكفِ مؤشرات العموم أو التطبيق لتحديد الفئة.",
    rules.SPECIFIC: "تظهر قرائن على تطبيق على حالة محددة أو مناقشة أسباب الطعن.",
    rules.CORRUPT: "رُصد طول زائد أو حذف أو عيب قراءة محتمل. قد يكون الحذف لإخفاء الأسماء.",
    rules.OUTSIDE: "تظهر قرائن على عرض الوقائع أو دفاع أحد الخصوم، وقد يتضمن المقطع ردًا عليه.",
    rules.DUP: "تكررت الصياغة بعد التوحيد داخل القيد نفسه. راجع الرقم الممثل.",
    rules.SUMMARY: "قِصر أو أسلوب عناوين وفهرسة. لا يكفي بمفرده لإثبات قاعدة مستقلة.",
}
QUERY = """SELECT d.*,s.title other_title,s.url other_url,s.page other_page
FROM decisions d LEFT JOIN sources s ON s.doc=d.matched ORDER BY d.pid"""
HEADER = [
    "رقم المقطع",
    "الطعن",
    "السنة القضائية",
    "الجلسة",
    "الفرع",
    "الفرز",
    "سبب الفرز",
    "المقطع بعد ضبط الحدود",
    "اسم النشر",
    "الموضع",
    "الرابط",
    "درجة المصدر",
    "نوع المادة",
    "رابط تأييد البيانات",
    "المقطع الممثل",
    "نسخ الجلسة",
    "تكرار الصياغة بكل الجلسات",
    "نوع المطابقة",
    "منشور الأسباب",
    "موضعه",
    "رابطه",
    "النص المقابل في الأسباب",
    "سياق قبله",
    "سياق بعده",
    "معرف النص",
    "بداية المقطع",
    "النهاية المنقحة",
    "النهاية الأصلية",
    "معرف نص الأسباب",
    "البداية فيه",
    "النهاية فيه",
    "ملاحظة القراءة الفردية",
]


def passage(base, r):
    if r["matched"] is None:
        return ["", "", "", "", "", "", ""]
    body = base.execute(
        "SELECT Body FROM DocumentText WHERE Id=?", (r["matched"],)
    ).fetchone()[0]
    start, end = r["lo"], r["hi"]
    label = "نفس المنشور" if r["doc"] == r["matched"] else "منشور آخر"
    return [
        label,
        r["other_title"],
        r["other_page"],
        r["other_url"],
        body[start:end],
        body[max(0, start - 165) : start],
        body[end : end + 165],
    ]


def row(base, r):
    decision = r["decision"]
    return [
        r["pid"],
        r["appeal"],
        r["year"],
        r["day"],
        r["branch"],
        decision,
        REASONS[decision],
        r["quote"],
        r["title"],
        r["page"],
        r["url"],
        TRUST[r["trust"]],
        TYPES[r["kind"]],
        r["supporting"],
        r["leader"],
        r["copies"],
        r["total"],
        *passage(base, r),
        r["doc"],
        r["start"],
        r["end"],
        r["original_end"],
        r["matched"],
        r["lo"],
        r["hi"],
        NOTES.get(r["pid"], ""),
    ]


def report_counts(db):
    counts = dict(db.execute("SELECT decision,count(*) FROM decisions GROUP BY 1"))
    stats = {
        "categories": counts,
        "total": sum(counts.values()),
        "priority": sum(counts[k] for k in SHORT),
    }
    for key, field in [("sessions", "eid"), ("wordings", "wording")]:
        stats[key] = db.execute(
            f"SELECT count(distinct {field}) FROM decisions"
        ).fetchone()[0]
        stats[key + "Priority"] = db.execute(
            f"SELECT count(distinct {field}) FROM decisions WHERE decision IN (?,?)",
            SHORT,
        ).fetchone()[0]
    stats["trimmed"] = db.execute(
        "SELECT count(*) FROM audit WHERE end<original_end"
    ).fetchone()[0]
    stats["other"] = db.execute(
        "SELECT count(*) FROM decisions WHERE matched<>doc AND decision=?",
        (rules.CONFIRMED,),
    ).fetchone()[0]
    return stats


def render(dest, desk, stats):
    template = Path(__file__).with_name("principles.tpl").read_text()
    payload = json.dumps(
        [stats, SHORT, desk], ensure_ascii=False, separators=(",", ":")
    ).replace("<", r"\u003c")
    (dest / "index.html").write_text(template.replace("___REVIEW___", payload))
    (dest / "counts.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2))


def export(base, dest):
    with readonly(dest / "review.db") as db, readonly(base / "library.db") as source:
        db.row_factory = sqlite3.Row
        entries = [row(source, r) for r in db.execute(QUERY)]
        stats = report_counts(db)
    main = [r for r in entries if r[5] in SHORT]
    examples = [r for r in entries if r[-1]]
    assert len(examples) == len(NOTES)
    save(dest / "all.csv", HEADER, entries)
    save(dest / "priority.csv", HEADER, main)
    save(dest / "examples.csv", HEADER, examples)
    save(dest / "duplicates.csv", HEADER, (r for r in entries if r[5] == rules.DUP))
    render(dest, main + [r for r in examples if r[5] not in SHORT], stats)


if __name__ == "__main__":
    export(*map(Path, sys.argv[1:3]))
