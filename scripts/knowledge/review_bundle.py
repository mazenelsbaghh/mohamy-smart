"""Package an offline, read-only, non-generating audit for the legal team."""

import hashlib
import json
import sys
import zipfile
from collections import Counter
from pathlib import Path

from issue_tags import anchors
from register_search import read
from third_followup import followup
from timeline import save

HERE = Path(__file__).parent


def law_inventory(w):
    rows = []
    for r in read(w.parent / "expansion", "register.csv"):
        if r[0] != "تشريع":
            continue
        rows.append([*r[2:4], r[1], r[4], *r[6:12]])
    save(
        w,
        "inventory.csv",
        [
            "الرقم",
            "السنة",
            "العنوان",
            "المجال",
            "الإصدار",
            "النشر",
            "العمل بحسب الفهرس",
            "حالة الفهرس",
            "المرجع",
            "الملف",
        ],
        rows,
    )


def links(w):
    docs = json.loads((w / "court-check.json").read_text())
    entries = []
    for row in read(w, "reviewed.csv"):
        if row[5] != "بحث في الأسباب":
            continue
        b = docs[row[-1]]["best"]
        for topic, term, prompt in anchors(b):
            entries.append(
                [*row[:3], topic, term, prompt, b["match"], b["url"], row[-1]]
            )
    save(
        w,
        "topics.csv",
        [
            "الطعن",
            "السنة",
            "الجلسة",
            "محور محتمل",
            "كلمة داخل الأسباب",
            "سؤال عند القراءة",
            "موضع الهوية",
            "المرجع",
            "المفتاح",
        ],
        entries,
    )


def working_set(w):
    links(w)
    law_inventory(w)
    followup(w)
    results = Counter(r[3] for r in read(w, "outcomes.csv"))
    extra = Counter(r[3] for r in read(w, "case_review.csv"))
    added = list(read(w, "volumes.csv"))
    status = Counter(r[3] for r in read(w, "date_review.csv"))
    cases = list(read(w, "reviewed.csv"))
    counts = Counter(r[5] for r in cases)
    cards = list(read(w, "memo.csv"))
    changes = list(read(w, "changes.csv"))
    docs = list(read(w, "drive.csv"))
    laws = list(read(w, "conflicts.csv"))
    report = f"""# مراجعة مواد الدفاع والتشريعات المصرية

افتح index.html في متصفح حديث. البحث والفرز يعملان محليًا. تتيح أزرار آخر مراجعة عرض التواريخ غير المسنودة والطعون خارج البطاقات. بعد التصفية اختر «تنزيل النتائج فقط» لحفظ الصفوف المطابقة. فتح المراجع الخارجية يتطلب اتصالًا وصلاحية الاطلاع على الملف عند الاقتضاء. لم تُنقل أي نسخة أصلية إلى الحزمة.

## الطعون

جرى فحص {len(cases)} قيدًا بمفتاح يجمع رقم الطعن والسنة القضائية والجلسة. لا يمثل ذلك عدد أحكام فريدة مكتملة. حُفظ الأصل في reviewed.csv حتى عند اكتشاف خطأ أو تكرار.

- في memo.csv عدد {counts["للمراجعة بالمذكرة"]} بطاقة بحث للمحامي. تحقق من وجه الشبه بالواقعة، والحيثيات الكاملة، وحدود النص زمنيا قبل الاستشهاد. مستوى السند يفرق بين ملف الناشر وصورة الأسباب والنشر القانوني والكتاب. مطابقة البيانات لا تعني تصديقًا رسميًا من المحكمة. «مقتطف مقابل سابقًا» فقط يشير إلى اقتباس قصير نقل من المجموعة السابقة. باقي النصوص أسئلة وصياغات بحثية لا تُنسب لفظا إلى المحكمة.
- يتتبّع case_review.csv كل القيود الـ{sum(extra.values())} التي كانت خارج البطاقات. أضيفت {extra["للمراجعة بالمذكرة"]} بطاقة، منها {sum(r[7] == "إحالة من شرح منشور" for r in cards)} من شروح منشورة تحتاج أصل الحكم قبل الاستشهاد. لا تضف عدد البطاقات الجديدة مرة أخرى إلى الإجمالي.
- في outcomes.csv إعادة قراءة {sum(results.values())} بطاقة من الرصيد السابق. ظهر منطوق مستقل في {results["منطوق مستقل في النسخة"]} نسخ، وفي {results["نتيجة في ختام الأسباب"]} استخلصت النتيجة من ختام الأسباب. لا تنقل الخلاصة باعتبارها اقتباسًا. تضم {sum(bool(r[14]) for r in cards)} بطاقة مرجعًا إضافيًا لمقابلة الهوية، وقد تتداخل الفئات. مطابقة بيانات الفهرس لا تثبت وحدها نص الحكم.
- في pending.csv عدد {counts["للمقابلة"]} بطاقة مبدئية منفصلة لأن بيانات الإحالة لم تكتمل داخل المتن. لا تستخدمها قبل مطابقة الأصل.
- يربط topics.csv الكلمات الموجودة في أسباب {counts["بحث في الأسباب"]} قيدًا بأسئلة بحثية. قد يرد المصطلح في عرض دفاع أحد الخصوم، لذلك لا يعتبر مبدأ أقرته المحكمة. لا تنقل عنوان الفهرس باعتباره منطوق الحكم.
- بقي {counts["فحص النص"]} نصًا لم تتأكد حدود أسبابه ومنطوقه، و{counts["مصدر غير مكتمل"]} قيدًا دون نص مساند كاف، و{counts["معزول"]} حالة معزولة يُبيّن الجدول سبب كل منها. المراجع المختلفة لا تُدمج لمجرد تطابق رقم الطعن. يظل الاختلاف مسجلًا ولو توافر تصحيح محتمل.
- روابط كتب الأسانيد تحمل اسم الكتاب أو الملف. بصمات SHA-256 للمستند أو نص الناشر المتاح محليًا. موضع النص إن وجد يقاس بعد توحيد المسافات في النسخة المحلية ولا يمثل رقم الصفحة.

## القوانين

- يبين date_review.csv مصير {sum(status.values())} حالة كانت معلقة. حصلت {status["سند للبدء"]} على سند للبدء، و{status["ترجيح فقط"]} على ترجيح برقم العدد يحتاج مقابلة الأصل، و{status["نشر فقط"]} على تاريخ النشر وحده مع استثناء زمني. بقيت {status["بانتظار الدليل"]} دون سند كاف للجمع بين النشر والبدء.
- conflicts.csv يتتبع الحالات الـ{len(laws)}. لعدد {sum(bool(r[5]) and "ترجيح" not in r[3] for r in laws)} منها سند للنشر وبدء عام. لا يُعتمد على التواريخ الموسومة بالترجيح. حقل البداية البحثية مجرد مرشح مأخوذ من عبارة النص أو حساب مشروط وليس تاريخ نفاذ معتمدًا. الفراغ يعني أن الدليل لا يكفي. التعارض مع الفهرس محفوظ. أحيانا يختلف تاريخ التوقيع عن النشر أو يسري نص محدد في تاريخ آخر.
- editions.csv يوثق {len(list(read(w, "editions.csv")))} نصًا بالملف وموضع الحكم الزمني وبصمته. قد تتكرر القوانين في أكثر من جدول. لا تجمع أعداد الصفوف. تاريخ بدء الإصدار الأصلي لا يحدد بمفرده القانون الواجب التطبيق الآن أو يوم الواقعة.
- laws.csv يقابل 1206 نسخة محلية بالفهرس وبالقرائن المتاحة. inventory.csv سجل اكتشاف موسع من الفهرس السابق يشمل 16403 قيد تشريع، منها عناوين فقط. أرقام الفهرس وتواريخه غير معتمدة تلقائيًا.
- changes.csv يضم {len(changes)} موضعًا، تشمل الإلغاءات والتعديلات وتكرار القانون عبر الصفحات. منها {sum(r[8] == "علاقة من العنوان" for r in changes)} علاقة قديمة مأخوذة من العناوين فقط. راجع نص كل تعديل، وأحكام الانتقال والإلغاء، وأحكام الدستورية ذات الصلة. لا يمثل الجدول حصرًا كاملا لكل تعديل.
- يضيف volumes.csv عدد {len(added)} ملفًا من الدرايف، تشمل {sum(int(r[3]) for r in added)} صفحة أو وحدة نصية، منها {sum(int(r[4]) for r in added)} صفحة قرئت آليًا. يُحسب المستند النصي وحدة واحدة.
- تضم قائمة drive.csv عدد {len(docs)} ملفًا من مجموعة المستخدم منها {len({r[6] for r in docs})} بصمة مختلفة. وتضم books.csv مصادر البحث في الكتب بما فيها النسخ السابقة. قد تتداخل القائمتان. صفحات القراءة الآلية وسيلة بحث، وليست نصًا معتمدًا.

## إعادة الفحص

هذه الحزمة للمطالعة. تحتفظ مساحة المشروع بصور المصادر ومدخلات البحث خارج الحزمة. لإعادة بناء الجداول من اللقطات المحلية استخدم بيئة القارئ في المشروع وشغّل `python scripts/knowledge/rebuild_review.py output/legal-knowledge/review`. تتطلب إعادة البناء أيضًا أرشيف الجولة السابقة. فتح الصفحة وحده لا يشغّل هذه الأدوات.

لا تحتوي الحزمة على ملفات قضايا العملاء أو أوامر نشر أو تهيئة تلقائية للموديلات. جميع المخرجات للمراجعة المحلية ولم تستبدل النسخة السابقة أو تغيّر الإنتاج.
"""
    (w / "README.md").write_text(report)
    files = [
        "memo",
        "volumes",
        "outcomes",
        "case_review",
        "date_review",
        "reviewed",
        "pending",
        "topics",
        "conflicts",
        "laws",
        "editions",
        "changes",
        "inventory",
        "drive",
        "books",
    ]
    data = {key: list(read(w, key + ".csv")) for key in files}
    headers = {
        k: [(w / (k + ".csv")).read_text(encoding="utf-8-sig").splitlines()[0]]
        for k in files
    }
    template = (HERE / "review.html").read_text()
    script = (
        json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        .replace("<", "\\u003c")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )
    (w / "index.html").write_text(
        template.replace(
            "__HEADERS__", json.dumps(headers, ensure_ascii=False)
        ).replace("__DATA__", script)
    )
    deliver = ["index.html", "README.md", *(x + ".csv" for x in files)]
    (w / "SHA256SUMS").write_text(
        "".join(
            hashlib.sha256((w / n).read_bytes()).hexdigest() + "  " + n + "\n"
            for n in deliver
        )
    )
    with zipfile.ZipFile(
        w / "defense-review.zip", "w", compression=zipfile.ZIP_DEFLATED
    ) as z:
        for n in deliver + ["SHA256SUMS"]:
            z.write(w / n, n)
    print({k: len(v) for k, v in data.items()})


if __name__ == "__main__":
    working_set(Path(sys.argv[1]))
