"""Checks for the full library: coverage first, then behaviour of the reader. Run with the reader environment."""

import json
import re
import sqlite3
import subprocess
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1] / "output" / "legal-library"
sys.path.insert(0, str(HERE))
from articles import DIGITS, MARK, REPEALED, ordinal, report_at, split, versions, without_heading
from build_rulings import FIRST_NEW
from build_statutes import SYRIAN
from retrieve_all import named, normalize, timing


def db(name):
    conn = sqlite3.connect((ROOT / name).as_uri().replace(" ", "%20") + "?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def ask(text, as_of=None, step="AnalysisDefense"):
    out = subprocess.run(
        [sys.executable, "-I", "-B", "-X", "utf8", str(HERE / "retrieve_all.py"), str(ROOT)],
        input=json.dumps({"step": step, "text": text, "asOf": as_of}), capture_output=True, text=True, timeout=35, env={"OMP_NUM_THREADS": "1"}, check=True,
    )  # fmt: skip
    return json.loads(out.stdout)


class Coverage(unittest.TestCase):
    def test_every_hearing_has_a_labelled_passage(self):
        old = sqlite3.connect((ROOT.parent / "cassation-rag" / "rag.db").as_uri().replace(" ", "%20") + "?mode=ro", uri=True)
        new = db("rulings.db")
        wanted = {r[0] for r in old.execute("select eid from hearing")}
        self.assertEqual(len(wanted), 22661)
        held = {r[0] for r in new.execute("select distinct eid from passage where length(body)>40")}
        self.assertEqual(wanted, {e for e in held if e < FIRST_NEW})
        self.assertEqual({r[0] for r in new.execute("select eid from hearing")}, {r[0] for r in new.execute("select distinct eid from passage")})
        self.assertFalse(new.execute("select 1 from passage where level not in ('quote','reasons','official','book')").fetchone())
        self.assertEqual(new.execute("select count(*) from passage").fetchone()[0], new.execute("select count(*) from vector").fetchone()[0])

    def test_checked_quotes_are_unchanged(self):
        old = sqlite3.connect((ROOT.parent / "cassation-rag" / "rag.db").as_uri().replace(" ", "%20") + "?mode=ro", uri=True)
        kept = {(r[0], r[1]) for r in db("rulings.db").execute(f"select eid,body from passage where level='quote' and eid<{FIRST_NEW}")}
        self.assertEqual({(r[0], r[1]) for r in old.execute("select eid,body from passage where level='quote'")}, kept)

    def test_other_courts_are_held_once_and_named(self):
        new = db("rulings.db")
        counts = dict(new.execute("select court,count(*) from hearing group by 1").fetchall())
        self.assertEqual(set(counts), {"محكمة النقض", "المحكمة الدستورية العليا", "المحكمة الإدارية العليا"})
        self.assertEqual(new.execute("select court,appeal,year,kind from hearing where eid>=? and court<>'محكمة النقض' group by 1,2,3,4 having count(*)>1", (FIRST_NEW,)).fetchall(), [])
        self.assertFalse(new.execute("select 1 from hearing a join hearing b on a.appeal=b.appeal and a.year=b.year and a.court=b.court where a.eid>=? and b.eid<? limit 1", (FIRST_NEW, FIRST_NEW)).fetchone())
        self.assertFalse(new.execute("select 1 from hearing where eid>=? and not day glob '[12][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'", (FIRST_NEW,)).fetchone())

    def test_regulations_know_their_law(self):
        laws = db("statutes.db")
        for text, number in [("المادة 5 من اللائحة التنفيذية لقانون البناء رقم 119 لسنة 2008", "144"), ("المادة 5 من اللائحة التنفيذية للقانون رقم 151 لسنة 2020", "816")]:
            self.assertEqual([e["number"] for e, _ in named(laws, text, None)], [number])
        self.assertEqual([e["number"] for e, _ in named(laws, "المادة 5 من القانون رقم 151 لسنة 2020", None)], ["151"])

    def test_all_consolidated_articles_are_present_and_whole(self):
        old = sqlite3.connect((ROOT.parent / "legal-knowledge" / "laws.db").as_uri().replace(" ", "%20") + "?mode=ro", uri=True)
        new = {(r[0], r[1]): r[2] for r in db("statutes.db").execute("select edition,item,body from article")}
        repealed = {(r[0], r[1]) for r in db("statutes.db").execute("select edition,item from article where whole=4")}
        # The first publisher ran footnotes, schedules or its own signature into these last articles. The schedules are now rows of their own.
        trimmed = {("narcotics", "56"), ("notary_fees", "39"), ("pharmacy", "96"), ("police", "131"), ("traffic", "84"), ("vat", "74"), ("weapons", "37"), ("wills", "82")}
        # The completed copy of a cut article may differ in digits and spelling marks, never in letters.
        flat = lambda t: re.sub("[^ء-ي0-9]", "", normalize(t.translate(DIGITS)))
        for edition, item, body in old.execute("select edition,item,body from part where edition not like 'mks-%'"):
            if edition == "ps1985":
                continue  # an amending law: its articles are now told apart from the articles of the law of 1929 it quotes
            if item == "—" and (edition, item) not in new:
                self.assertGreater(len([1 for e, _ in new if e == edition]), 1)  # now held article by article
                continue
            held = new[edition, item]
            if (edition, item) in repealed:
                self.assertIn(flat(body)[-15:], flat(held))
                continue
            if (edition, item) in trimmed:
                self.assertTrue(flat(body).startswith(flat(held)[:60]), (edition, item))
                continue
            if (edition, item) == ("economic", "22"):
                body = re.sub(r"^https?://\S+\s*", "", body)  # a stray link of the publisher
            if body.rstrip().endswith("…"):
                start = re.sub(r"(?<=[.)]) *\(ا[ء-ي ]*$", "", body.rstrip().rstrip("…"))  # a short text can stop inside the next chapter's heading
                self.assertTrue(flat(held).startswith(flat(without_heading(start))), (edition, item))
            else:
                self.assertEqual(held, without_heading(body))

    def test_no_article_is_silently_cut(self):
        rows = db("statutes.db").execute("select edition,item from article a join edition e on e.id=a.edition where e.origin='ميزان' and whole=1 and rtrim(body) like '%…'").fetchall()
        self.assertEqual([tuple(r) for r in rows], [])
        self.assertFalse(db("statutes.db").execute("select 1 from article a join edition e on e.id=a.edition where e.origin='ميزان' and whole=1 and length(body) in (6000,7000,9000)").fetchone())


    def test_former_and_repealed_texts_never_pass_as_the_article(self):
        laws = db("statutes.db")
        self.assertFalse(laws.execute("select 1 from article where whole in (1,2) and (body like '%النص النهائي للمادة%' or body like '%النص الأصلي للمادة:%') limit 1").fetchone())
        for whole in (4, 5):
            row = laws.execute("select e.*,a.item from article a join edition e on e.id=a.edition where a.whole=? and e.status<>'ملغي' limit 1", (whole,)).fetchone()
            self.assertFalse(timing(row, None, row["item"], whole)[0])

    def test_schedules_are_held_apart_from_articles(self):
        laws = db("statutes.db")
        for law in ("narcotics", "weapons", "traffic", "vat"):
            self.assertTrue(laws.execute("select 1 from article where edition=? and whole=3 and item like '%جدول%'", (law,)).fetchone(), law)

    def test_repeals_read_in_the_repealing_law(self):
        held = {(r[0], r[1]): r[2] for r in db("statutes.db").execute("select number,year,status from edition where kind='قانون'")}
        for law in (("35", "1976"), ("13", "1979"), ("10", "2013"), ("34", "1971"), ("198", "1956")):
            self.assertEqual(held[law], "ملغي", law)


    def test_only_egyptian_law_in_force_in_egypt_is_held(self):
        laws = db("statutes.db")
        abroad = "select e.title from article a join edition e on e.id=a.edition where a.body like ?"
        for mark in ("%قصر السيف%", "%أمير الكويت%", "%رئيس دولة الإمارات%", "%المجلس الوطني الاتحادي%"):
            self.assertEqual(laws.execute(abroad, (mark,)).fetchall(), [], mark)
        for r in laws.execute("select e.title,a.body from article a join edition e on e.id=a.edition where e.year between '1958' and '1961'"):
            self.assertIsNone(SYRIAN.search(" ".join(r[1].split())), r[0])
        self.assertIn("بالترخيص لوزير البترول", laws.execute("select title from edition where kind='قانون' and number='110' and year='2015'").fetchone()[0])


    def test_archive_laws_come_only_from_transcribed_scans(self):
        laws = db("statutes.db")
        rows = laws.execute("select id,title,number,year,method,note from edition where origin='منشورات قانونية'").fetchall()
        self.assertGreater(len(rows), 30)
        for ident, title, number, year, method, note in rows:
            self.assertEqual(method, "نقل من الصورة", ident)
            self.assertTrue((ROOT / "manshurat" / "read" / (ident[4:] + ".txt")).exists(), ident)
            self.assertIn(number, title.translate(DIGITS), ident)
            self.assertNotIn("العدد", title, ident)
            self.assertIn("العدد", note, ident)
        fee = laws.execute("select a.body from article a join edition e on e.id=a.edition where e.number='153' and e.year='2018' and a.item like '1 من النص%' order by a.item").fetchone()[0]
        self.assertIn("200) جنيه عن استخراج جواز السفر", fee)


class Splitting(unittest.TestCase):
    def test_spelled_ordinals_above_twenty(self):
        words = ["العشرون", "الحادية والعشرون", "الثانية والعشرين", "التاسعة والعشرون", "الثلاثون", "الحادية والثلاثون", "الخامسة والأربعون", "الحادية والستون"]
        for word, number in zip(words, (20, 21, 22, 29, 30, 31, 45, 61)):
            m = MARK.search(f"\nالمادة {word} - نص\n")
            self.assertEqual(ordinal(m["word"]), number, word)

    def test_next_chapter_heading_is_not_part_of_an_article(self):
        text = "يعاقب بالحبس كل من خالف أحكام هذا القانون."
        for heading in ("\nالباب السادس\nأحكام ختامية", "\nأحكام ختامية", "\n(الفصل الأول)\nنقل الأشياء", " الباب السادس أحكام ختامية", " (الفصل الخامس) أحكام ختامية", " (الفصل الثاني مكررًا) المندوبون", " (الفصل الثاني عشر) في البطلان", "\nالباب الثانى\nالمهن\nالفصل الأول\nالخصم", "\nالباب الرابع: أحكام عامة وانتقالية"):
            self.assertEqual(without_heading(text + heading), text, heading)
        for kept in (
            text,
            "يضاف باب جديد نصه الآتي:\nالباب الرابع\nالعلاج النفسي",
            "تقسم الموارد إلى ما يأتي.\nالباب الأول: الضرائب\nالباب الثاني: المنح",
            "تسري على هذه العقود الأحكام الواردة في الباب السادس",
            "تسري الشروط المنصوص عليها في المادة (3) (الباب الأول من القانون المدني)",
            "لا يخل ذلك بما ورد من أحكام عامة",
            "يشمل الامتحان:\n(أ) القسم الأول في نهاية السنة الثالثة.\n(ب) القسم الثاني من الامتحان النهائي في السنة الرابعة",
            text + "\nالفصل السادس\nفى الاجازات\nمادة ه11\nتبدأ العطلة القضائية أول يولية",
            text + "\nالفصل الرابع\nقواعد التعامل\n(مضاف بالقرار رقم 45 لسنة 1999)",
        ):
            self.assertEqual(without_heading(kept), kept)

    def test_versions_of_an_article(self):
        both = "النص النهائي للمادة تبعاً لآخر تأثير ب مادة 36 من قانون رقم 153 لسنة 1954\nبشأن لائحة الكلية. نشر بتاريخ 27 / 03 / 1954\n{}\nالنص الأصلي للمادة:\nتمنح الجامعة الدرجات الآتية"
        self.assertEqual(versions(both.format("ملغاة")), ("", REPEALED, "تمنح الجامعة الدرجات الآتية", "المادة 36 من القانون رقم 153 لسنة 1954"))
        text, whole, former, _ = versions(both.format("تمنح الجامعة درجة الدكتوراه وحدها"))
        self.assertEqual((text, whole, former), ("تمنح الجامعة درجة الدكتوراه وحدها", 1, "تمنح الجامعة الدرجات الآتية"))
        later = versions("يعاقب بالحبس كل من خالف ذلك.\nالنص النهائى للمادة بتاريخ : 07-05-1983\nيعاقب بالسجن كل من خالف ذلك.")
        self.assertEqual(later[0], "يعاقب بالسجن كل من خالف ذلك.")
        self.assertEqual(versions("يؤخذ الرأي على أبعدها عن النص الأصلى أولا")[1:3], (1, ""))

    def test_memorandum_ends_the_law(self):
        law = "مادة 1\nيعمل بأحكام هذا القانون في جميع الأحوال.\nمادة 2\nينشر هذا القانون في الجريدة الرسمية ويعمل به من تاريخ نشره.\n"
        self.assertEqual(report_at(law + "المذكرة الإيضاحية\nلمشروع القانون\nمادة 3 من المشروع تنص على أحكام أخرى."), len(law))
        self.assertEqual(report_at(law), len(law))


class Reader(unittest.TestCase):
    def test_named_article_by_law_name_and_by_number(self):
        laws = db("statutes.db")
        for text, edition, item in [
            ("طبقا للمادة 163 من القانون المدني", "civil", "163"),
            ("المادة 318 من قانون العقوبات", "penal", "318"),
            ("المادة 69 من القانون رقم 14 لسنة 2025", "labour", "69"),
        ]:
            found = [(e["id"], a["item"]) for e, a in named(laws, text, None)]
            self.assertIn((edition, item), found)
        self.assertEqual(named(laws, "المادة 163 بدون اسم", None), [])

    def test_new_procedure_code_is_not_offered_before_it_starts(self):
        laws = db("statutes.db")
        new = laws.execute("select * from edition where id='crpc2025'").fetchone()
        self.assertFalse(timing(new, "2026-12-25")[0])
        self.assertTrue(timing(new, "2027-10-02")[0])

    def test_criminal_defence_returns_both_kinds_with_levels(self):
        got = ask("جناية\nضبط المتهم وتفتيشه دون إذن من النيابة ولم يكن في حالة تلبس\nDefense Title: بطلان القبض والتفتيش لانتفاء حالة التلبس")
        kinds = [s["kind"] for s in got["sources"]]
        self.assertIn("تشريع", kinds)
        self.assertIn("نقض", kinds)
        self.assertTrue(all(s["level"] for s in got["sources"]))
        self.assertFalse([s for s in got["sources"] if s["branch" if s["kind"] == "نقض" else "kind"] == "مدني"])

    def test_unsplit_statute_text_is_reachable_and_flagged(self):
        row = db("statutes.db").execute("select a.body,e.title from article a join edition e on e.id=a.edition where e.number='100' and e.year='1964' and not whole limit 1 offset 30").fetchone()
        got = [s for s in ask(row["title"] + "\n" + row["body"][:300])["sources"] if s["level"] == "fragment"]
        self.assertTrue(got)
        self.assertIn("مقطع", got[0]["note"])

    def test_old_rent_case_brings_the_law_that_ends_it(self):
        text = "دعوى إخلاء شقة مؤجرة سنة 1980 بنظام الإيجار القديم وامتداد العقد لابن المستأجر بعد وفاته\nDefense Title: امتداد عقد الإيجار للأبناء طبقا للمادة 29 من القانون 49 لسنة 1977"
        now = ask(text, "2026-12-25")["sources"]
        self.assertTrue([s for s in now if "164 لسنة 2025" in s["title"] and s["number"] == "2"])
        self.assertTrue([s for s in now if "49 لسنة 1977" in s["title"] and s["number"] == "29"])
        self.assertLessEqual(len([s for s in now if s["kind"] == "تشريع"]), 6)
        rise = {s["number"] for s in ask("زيادة القيمة الإيجارية السنوية لمحل تجاري إيجار قديم", "2026-12-25")["sources"] if "164 لسنة 2025" in s["title"]}
        self.assertLessEqual({"2", "5", "6"}, rise)
        fresh = ask("عقد إيجار شقة محدد المدة سنة 2023 انتهت مدته والمستأجر رافض الإخلاء", "2026-12-25")["sources"]
        self.assertTrue([s for s in fresh if "165 لسنة 2025" in s["title"]])
        before = ask(text, "2024-01-01")["sources"]
        self.assertFalse([s for s in before if "164 لسنة 2025" in s["title"]])

    def test_named_ruling_is_found(self):
        row = db("rulings.db").execute("select h.* from hearing h join passage p using(eid) where p.level='book' and h.appeal>100 limit 1").fetchone()
        got = ask(f"ما جاء في الطعن رقم {row['appeal']} لسنة {row['year']} ق")
        self.assertIn((str(row["appeal"]), str(row["year"])), {(s["number"], s.get("year")) for s in got["sources"]})

    def test_each_dispute_gets_the_rulings_of_its_courts(self):
        admin = ask("طعن على قرار إداري\nDefense Title: عدم قبول دعوى إلغاء القرار الإداري لرفعها بعد الميعاد")["sources"]
        self.assertIn("المحكمة الإدارية العليا", {s.get("court") for s in admin})
        crime = ask("جناية\nDefense Title: بطلان القبض والتفتيش لانتفاء حالة التلبس")["sources"]
        self.assertNotIn("المحكمة الإدارية العليا", {s.get("court") for s in crime})
        row = db("rulings.db").execute("select * from hearing where court='المحكمة الدستورية العليا' and kind='دستورية' and appeal>100 order by day desc limit 1").fetchone()
        got = ask(f"المحكمة الدستورية العليا في القضية رقم {row['appeal']} لسنة {row['year']} ق دستورية")["sources"]
        self.assertIn((str(row["appeal"]), str(row["year"]), row["court"]), {(s["number"], s.get("year"), s.get("court")) for s in got})

    def test_an_article_struck_down_is_announced(self):
        said = ask("المادة 20 من القانون رقم 25 لسنة 1929 رؤية الأجداد للصغير")["warnings"]
        self.assertTrue([w for w in said if "بعدم دستورية" in w and "المادة 20" in w], said)

    def test_an_amending_law_never_claims_the_articles_it_quotes(self):
        text = "المادة الأولى\nيستبدل بنص المادة 53 من القانون رقم 103 لسنة 1961 النص الآتي:\nمادة 53 -\nتكون مدة الدراسة سنتين على الأقل\nالمادة الثانية\nينشر هذا القانون في الجريدة الرسمية"
        self.assertEqual([r[0] for r in split(text, True)[0]], ["1", "53 من النص المعدَّل", "2"])
        held = [r[0] for r in db("statutes.db").execute("select item from article a join edition e on e.id=a.edition where e.number='152' and e.year='2006'")]
        self.assertNotIn("53", held)
        self.assertIn("53 من النص المعدَّل", held)

    def test_headings_split(self):
        rows, _ = split("مادة 1\nنص المادة الأولى من القانون هنا\nمادة 2\nنص المادة الثانية من القانون هنا")
        self.assertEqual([r[0] for r in rows], ["1", "2"])


if __name__ == "__main__":
    unittest.main()
