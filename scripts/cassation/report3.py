"""Generate an Arabic closure report directly from the verified snapshot."""

import json
import sys
from pathlib import Path

from wave_report import readonly


def number(value):
    return f"{value:,}".translate(str.maketrans("0123456789,", "٠١٢٣٤٥٦٧٨٩٬"))


def write_report(dest):
    s = json.loads((dest / "counts.json").read_text())
    b = s["best"]
    n = number
    totals = s["baselineGaps"]
    with readonly(dest / "library.db") as db:
        blocked = "\n".join(
            f"- {host} · {n(denied)} رد بالرفض و{n(skipped)} رابط توقف جمعها على مستوى الموقع."
            for host, denied, skipped in db.execute(
                """SELECT Host,sum(Status LIKE 'blocked-%'),sum(Status='host-stop') FROM Retrieval WHERE Status LIKE 'blocked-%' OR Status='host-stop' GROUP BY Host"""
            )
        )
        visual = dict(
            db.execute("SELECT Decision,count(*) FROM VisualCheck GROUP BY Decision")
        )
        names = db.execute(
            "SELECT count(distinct Appeal||'/'||JudicialYear) FROM LibraryEntry"
        ).fetchone()[0]
        weak = db.execute(
            "SELECT count(*) FROM Progress WHERE HasReasons=1 AND BestType NOT IN ('inspected','reasons')"
        ).fetchone()[0]
        conflict = db.execute(
            "SELECT count(*) FROM Progress WHERE ReviewCount>0"
        ).fetchone()[0]
        recovered = db.execute(
            "SELECT count(*) FROM Retrieval WHERE Detail LIKE 'canonical https:%'"
        ).fetchone()[0]
        uncertain = db.execute(
            "SELECT count(*) FROM Retrieval WHERE Status='no-text'"
        ).fetchone()[0]
        old_index = db.execute(
            "SELECT count(*) FROM Retrieval WHERE Status='index-only'"
        ).fetchone()[0]
        agency = db.execute(
            "SELECT count(*) FROM Progress WHERE OfficialIndex=1 AND BestType IN ('inspected','reasons')"
        ).fetchone()[0]

    def cohort(name):
        d = totals[name]
        return " | ".join(
            map(n, [d["total"], d["raw"], d["qualified"], d["total"] - d["qualified"]])
        )

    report = f"""# مكتبة أحكام النقض المصرية | تقرير الدفعة الثالثة

[افتح المكتبة](index.html) · [كشف المتعذر](unresolved.csv) · [متابعة النواقص السابقة](baseline_followup.csv) · [قائمة الكتب](books.csv)

تضم نسخة المراجعة المحلية **{n(s["verifiedReaderEntries"])} قيدًا قابلًا للقراءة** من إجمالي {n(s["entries"])} قيدًا. منها **{n(s["eligibleReasons"])} قيدًا بأسباب منشورة مؤيّدة المصدر**. يُحتسب القيد مرة واحدة بحسب رقم الطعن والسنة القضائية وتاريخ الجلسة. عدد أزواج الرقم والسنة دون التاريخ {n(names)}، وقد يختلف الفرع أو الجلسة للزوج نفسه. لا تمثل هذه الأعداد حصرًا لكل أحكام مصر.

## استخدام المكتبة

افتح index.html في متصفح حديث على الكمبيوتر. يعمل البحث المحلي دون اتصال، وتحتاج روابط المصادر إلى الإنترنت وقد تتطلب إذنًا لفتح الملف. اكتب مثلاً «٣٠٤١١ / ٨٣» أو اختر الفرع والموضوع ودرجة المصدر. البحث السريع يفحص البيانات والمقتطفات. اضغط «بحث في النصوص» لفحص العبارة في المتن المحفوظ ضمن الفلاتر الحالية. افتح «سبب التصنيف ومرجع المطابقة» لقراءة أساس الثقة. قد يتكرر القيد في أكثر من نتيجة لاختلاف المنشور أو الفقرة.

| أفضل مادة لكل قيد | العدد |
|---|---:|
| نسخة منشورة فُحصت صفحاتها الخمس بصريًا | {n(b["inspected"])} |
| أسباب منشورة أخرى | {n(b["reasons"])} |
| أفضل المتاح ملخص رسمي | {n(b["summary"])} |
| أفضل المتاح مقتطف | {n(b["extract"])} |
| صفحة من كتاب فقط | {n(b["page"])} |
| فهرس رسمي فقط | {n(b["index"])} |
| لم يستوفِ أي نص شرط العرض | {n(b["missing"])} |

المجموع في القارئ {n(s["readerPublications"])} مادة، وقد تشترك مواد عديدة في جلسة واحدة. تظهر {n(s["officialSummaries"])} جلسة ذات ملخص رسمي، منها جلسات لها أسباب منشورة أيضًا. وجدنا بيانات من المحكمة لـ{n(s["officialIndex"])} قيدًا، بينها {n(agency)} قيدًا له أسباب مؤيّدة. وجود بيانات رسمية للقيد لا يثبت أن المحكمة نشرت متن الناشر الآخر.

## نتيجة متابعة القيود القديمة

| مجموعة العمل | بدأنا بها | عثرنا على أسباب ولو منفردة | أسباب مؤيّدة | بلا أسباب مؤيّدة |
|---|---:|---:|---:|---:|
| لها رابط تفصيلي | {cohort("detail")} |
| بقية القيود | {cohort("other")} |

سُجّلت نتيجة لكل قيد من الـ٣٥٬٧٨١ في [متابعة النواقص](baseline_followup.csv). عثرنا على أسباب لـ{n(s["priorMissingNowWithReasons"])} قيدًا منها، واستوفى {n(sum(x["qualified"] for x in totals.values()))} شرط عرض الأسباب. شمل فحص المرشحين القدامى جميع الـ{n(s["priorLeads"])}، أضيف {n(s["priorLeadAdded"])} منهم للفهرس. رُصد {n(s["newLeads"])} مرشحًا آخر، أضيف {n(s["newLeadAdded"])} منهم. [القرارات والأسباب](leads.csv) و[مصادر المرشحين](lead_sources.csv) منفصلة عن الأحكام المعروضة.

## المتعذر وحدود الثقة

يضم [كشف المتعذر](unresolved.csv) **{n(s["entries"] - s["eligibleReasons"])} قيدًا**. منها {n(s["remainingWithoutReasons"])} بلا أسباب مستخرجة و{n(weak)} لها أسباب لم تستوفِ شرط تأييد المصدر. قد تتوافر مقتطفات أخرى مؤيدة للقيد نفسه. تُظهر حالة الروابط الفرق بين مادة حُفظت وصفحة تعذّر الوصول إليها. لا يعني نجاح التنزيل تطابق بيانات الطعن.

{blocked}

لم نحاول تجاوز منع الوصول. عدد الطلبات المباشرة في سجل الجمع {n(s["retrievalRequests"])}. لا يُعدّ الرابط الذي وصلنا إليه في أرشيف شهري طلبًا مباشرًا إضافيًا. استُعيد {n(recovered)} رابطًا باستخدام العنوان المطابق بعد حذف إضافات العرض أو التتبّع. بلغ عدد الروابط الأخرى التي تعذّر استخراج نص منها {n(uncertain)}. بلغ عدد وثائق المحكمة التي اقتصر المتاح منها على الفهرس بعد تعذّر قراءة تفاصيلها {n(old_index)}. احتُفظ برابط قديم غير صالح في سجل التدقيق وحده ضمن الإحالات، واستُخدم رابط نشر بديل للطعن ٩ لسنة ١١ ق، جلسة ١ مايو ١٩٤١.

- **رسمي** يخص مادة المحكمة ذاتها، مثل الفهرس أو ملخص الوثيقة.
- **موثوق · كتاب** يحدد اسم الإصدار ورابطه ورقم الصفحة وبصمة الملف. قد تكون المادة مقتطفًا.
- **شبه موثوق** تطابق بيانات القيد في منشورين مختلفين. ضمنها {n(s["volumeMatched"])} قيدًا بمقتطفات موسوعة تطابقت أيضًا مع الفرع وسنة المكتب الفني وصفحة الطبع في فهرس آخر. [تفاصيل المطابقة](volume_support.csv). هذا لا يضمن استقلال الأصل أو التطابق الحرفي للأسباب.
- **غير مؤكد** محفوظ للتدقيق وخارج نتائج القارئ. التصنيف الآلي للأسباب والموضوعات والمقاطع يحتاج مراجعة. إجمالي المواد المعتمدة قانونيًا {n(s["approved"])}.

توجد {n(s["pendingRecords"])} إحالة مفتوحة، قد تتكرر لنفس القيد أو تخص مرشحًا خارج الفهرس. ترتبط إحالات مفتوحة بـ{n(conflict)} قيدًا مفهرسًا. يسجل [كشف المراجعة](review.csv) سبب كل إحالة وحالتها. لا تُجمع أعداد الإحالات مع عدد القيود المتعذرة.

## الكتب والصور

شمل الفحص {n(s["pdfs"])} ملف PDF فيها {n(s["pages"])} صفحة، و{n(s["compilationFiles"])} ملف Word، استُخرجت فقرات من {n(s["wordBooks"])} منها. تعذّر فتح [ملف أحكام الهيئة العامة حتى مارس ٢٠١٩](https://drive.google.com/file/d/1hppeVib63NhsqDzvXxMakB-bOgRKGB4Q/view) بحجم ١٦٬٠٤٢ بايت، فاستُبعد من عدد الكتب المقروءة.

شُغّلت قراءتان آليتان لـ{n(s["ocr"])} صفحة مصورة. [القراءات الآلية](image_readings.csv) دلائل للبحث فقط. فُحصت مواضع {n(sum(visual.values()))} إحالة بصريًا، تطابقت {n(visual["matched"])} وصُحّح {n(visual["corrected"])} وبقيت {n(visual["pending"])} غير محسومة. [المقابلة البصرية](visual_checks.csv) تحفظ القراءة الأولى والتصحيح وصفحة الصورة. لم تدخل قراءة آلية بمفردها في مواد العرض. تتوفر [صور مواضع المراجعة](visual-evidence.zip) مرتبة حسب نتيجة المقابلة، ويبدأ اسم الصورة بأول ثمانية أحرف من بصمة الكتاب ثم رقم صفحة الملف.

## ملفات المراجعة

- [التغطية](coverage.csv) و[كل إحالات كل قيد](entry_sources.csv) و[مصادر النصوص](publications.csv). طابق الملفات بمعرّف القيد أو معرّف النص. المرجع الأساسي موروث وقد توجد مادة أفضل منه.
- [المحاولات وحالة كل رابط](retrieval.csv) يعرض إجمالي الطلبات. جدول Attempt داخل library.db يحفظ تفاصيلها. تُعاد المحاولة حتى ثلاث مرات بعد الطلب الأول للأخطاء المؤقتة. يتوقف الجمع عند منع الوصول.
- [المقاطع المرشحة](principles.csv) تشمل {n(s["eligiblePrinciples"])} مقطعًا مرشحًا من المصادر المؤيدة. قد تتكرر المعاني. لا يُستنتج منها عدد المبادئ الفريدة.
- قاعدة SQLite وملفات التدقيق وأرشيف الأدلة للاستخدام الداخلي، وتضم مواد خارج القارئ. النسخة منفصلة عن الإنتاج والتطبيق والنماذج ولا توجد متابعة يومية.
"""
    (dest / "README.md").write_text(report)


if __name__ == "__main__":
    write_report(Path(sys.argv[1]))
