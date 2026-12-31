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
sys.path[:0] = [str(HERE), str(HERE.parent / "cassation")]
from articles import DIGITS, MARK, QUOTED, REPEALED, UNFINISHED, amending, bis_name, changes_only, number_once, ordinal, report_at, split, versions, without_heading
from build_rulings import FIRST_NEW
from build_statutes import SYRIAN, law_pieces, scan_annex_head, scan_annexes, whole_number
from retrieve_all import SIGNS, named, normalize, plain, timing
from rag_words import root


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
        gone = {r[0] for r in db("statutes.db").execute("select id from edition where status in ('ملغي','منتهي الأثر')")}  # listed without their text
        self.assertFalse(gone & {e for e, _ in new})
        for edition, item, body in old.execute("select edition,item,body from part where edition not like 'mks-%'"):
            if edition in gone:
                continue
            if edition == "dispute_committees":
                continue  # the text was that of the amending law 6 of 2017, which is held under its own number
            if edition == "ps1985":
                continue  # an amending law: its articles are now told apart from the articles of the law of 1929 it quotes
            if item == "—" and (edition, item) not in new:
                self.assertGreater(len([1 for e, _ in new if e == edition]), 1)  # now held article by article
                continue
            item, body = whole_number(item, body)
            held = new[edition, item]
            if (edition, item) in repealed and (REPEALED, "") in (versions(body)[1:3], versions(without_heading(body))[1:3]):
                continue  # the text was the word «ملغاة» alone
            if (edition, item) in repealed:
                self.assertIn(flat(without_heading(body))[-15:], flat(held), (edition, item))
                continue
            if (edition, item) in trimmed:
                self.assertTrue(flat(body).startswith(flat(held)[:60]), (edition, item))
                continue
            if (edition, item) == ("economic", "22"):
                body = re.sub(r"^https?://\S+\s*", "", body)  # a stray link of the publisher
            if body.rstrip().endswith("…"):
                start = re.sub(r"(?<=[.)]) *\(ا[ء-ي ]*$", "", body.rstrip().rstrip("…"))  # a short text can stop inside the next chapter's heading
                self.assertTrue(flat(held).startswith(flat(without_heading(start))), (edition, item))
            elif UNFINISHED.search(body) and "____" not in body:  # completed from another copy
                self.assertTrue(flat(held).startswith(flat(body)) and len(held) > len(body), (edition, item))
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


    def test_a_copy_that_lacks_added_articles_says_so(self):
        laws = db("statutes.db")
        for key, added in {"firm-law-52-1981": "6 مكررًا 3 (القانون 154 لسنة 2007)", "firm-law-94-2015": "32 مكررًا (القانون 149 لسنة 2021)"}.items():
            self.assertIn(added, laws.execute("select note from edition where id=?", (key,)).fetchone()[0])

    def test_lettered_and_added_articles_have_their_own_numbers(self):
        laws = db("statutes.db")
        for key, item, start in (
            ("penal", "98", "يعاقب بالحبس كل من علم بوجود مشروع"),
            ("penal", "98 أ مكررًا", "يعاقب بالسجن وبغرامة"),
            ("penal", "98 ب مكررًا", "يعاقب بالحبس مدة لا تزيد على خمس سنين"),
            ("sports", "69 مكررًا 14", "يكون التحكيم على درجة واحدة"),
            ("firm-law-117-1958", "38 مكررًا 2", "تشكل بالنيابة الإدارية"),
        ):
            row = laws.execute("select body,whole from article where edition=? and item=?", (key, item)).fetchone()
            self.assertIsNotNone(row, (key, item))
            self.assertEqual((normalize(start), 1), (normalize(row[0])[: len(normalize(start))], row[1]), (key, item))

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
        said = laws.execute("select edition,item from article where whole=1 and length(body)<40 and (body like 'ملغاة%' or body like 'ملغاه%' or body like 'ملغي%' or body like 'ملغى%')").fetchall()
        self.assertEqual([tuple(r) for r in said], [])  # an article that only says it was repealed is never shown as in force
        self.assertEqual({w for w, in laws.execute("select whole from article where edition='firm-law-537-1954' and item in ('3','4')")}, {4})
        find = "select a.whole,a.body from article a join edition e on e.id=a.edition where e.kind='قانون' and e.number=? and e.year=? and a.item=?"
        for number, year, item, by in (("17", "1999", "600", "11 لسنة 2018"), ("127", "1955", "24", "90 لسنة 2025"), ("119", "2008", "36", "208 لسنة 2020"), ("91", "2005", "18", "151 لسنة 2026")):
            rows = laws.execute(find, (number, year, item)).fetchall()
            self.assertTrue(rows and all(w == 4 and by in t and len(t) > 100 for w, t in rows), (number, year, item))
        for number, year, item in (("122", "1982", "33"), ("67", "2016", "14"), ("17", "1999", "549"), ("12", "1996", "112")):  # repealed and enacted again, or never
            self.assertEqual([w for w, _ in laws.execute(find, (number, year, item))], [1], (number, year, item))
        parts = laws.execute("select a.item,a.whole,a.body from article a join edition e on e.id=a.edition where e.kind='قانون' and e.number='135' and e.year='2010'").fetchall()
        self.assertEqual(parts, [])  # a repealed law keeps its entry and loses its text
        self.assertEqual(laws.execute("select status from edition where kind='قانون' and number='135' and year='2010'").fetchone()[0], "ملغي")


class Records(unittest.TestCase):
    def test_every_edition_has_a_status(self):
        self.assertEqual(db("statutes.db").execute("select count(*) from edition where status='غير محدد'").fetchone()[0], 0)

    def test_what_is_not_official_egyptian_text_is_left_out(self):
        laws = db("statutes.db")
        changes = json.loads(Path(__file__).with_name("law_changes.json").read_text())
        for key in [*changes["left_out"], *changes["same_as"]]:
            self.assertIsNone(laws.execute("select 1 from edition where id=?", (key,)).fetchone(), key)

    def test_records_filed_wrongly_are_corrected(self):
        laws = db("statutes.db")
        self.assertEqual(laws.execute("select kind from edition where id='firm-law-382-1976'").fetchone()[0], "قرار")
        self.assertEqual(tuple(laws.execute("select number,year,parent from edition where id='web-100-1964-0'").fetchone()), ("63", "1965", "100/1964"))
        self.assertEqual(laws.execute("select number from edition where id='extra-27d537302c62d8ab'").fetchone()[0], "27")


class RepealedClauses(unittest.TestCase):
    def test_a_repealed_clause_is_never_shown_as_in_force(self):
        laws = db("statutes.db")
        for r in json.loads(Path(__file__).with_name("law_changes.json").read_text())["clauses"]:
            number, year = r["law"].split("/")
            found = laws.execute("select body from article a join edition e on e.id=a.edition where e.kind='قانون' and e.number=? and e.year=? and item=? and whole=1", (number, year, r["item"])).fetchall()
            self.assertTrue(found, r["law"])
            for (body,) in found:
                self.assertIn(f"[فقرة ملغاة بـ{r['by']}، وكان نصها: «{r['text']}»]", body)


class Splitting(unittest.TestCase):
    def test_spelled_ordinals_above_twenty(self):
        words = ["العشرون", "الحادية والعشرون", "الثانية والعشرين", "التاسعة والعشرون", "الثلاثون", "الحادية والثلاثون", "الخامسة والأربعون", "الحادية والستون"]
        for word, number in zip(words, (20, 21, 22, 29, 30, 31, 45, 61)):
            m = MARK.search(f"\nالمادة {word} - نص\n")
            self.assertEqual(ordinal(m["word"]), number, word)

    def test_sub_numbers_of_added_articles(self):
        for head, name in {
            "مادة 38 (مكررا — 2) — تشكل": " مكررا 2",
            "مادة 38 (مكررا) — يكون": " مكررا",
            "مادة 5 مكررا - 1 - كل من": " مكررا",  # the 1 opens a list
            "مادة 7 مكررًا (“أ”):": " مكررًا أ",
            "مادة 22 مكررا \"1\":": " مكررا 1",
            "مادة (242 مكررًا/أ) :": " مكررًا أ",
            "مادة 93 مكرراً (11) : نص": " مكرراً 11",
            "مادة 9 مكررا يعاقب": " مكررا",
            "مادة 9 : يعاقب": "",
        }.items():
            self.assertEqual(name, bis_name(MARK.search("\n" + head)["bis"]), head)

    def test_replaced_clauses_are_headings_in_an_amending_law(self):
        text = "\n".join((
            "المادة الأولى", "يستبدل بنصوص المواد 41 و71 بند 3 و117 فقرة ثالثة و140 النصوص الآتية :",
            "مادة 41 - يكون للمؤمن عليه أداء المبالغ المطلوبة منه", "مادة 71 بند 3 - يجمع المؤمن عليه بين المعاشين",
            "مادة 117 فقرة ثالثة - ويشترط لاستحقاق المبلغ مدة اشتراك", "مادة 5 فقرة ثانية من هذا القانون لا تسرى على ذلك",
            "مادة 140 - يجب تقديم الطلب فى الميعاد", "المادة الثانية", "ينشر هذا القانون فى الجريدة الرسمية"))
        rows, _ = split(text, True)
        self.assertEqual(["1", "41", "71", "117", "140", "2"], [name.split(" من النص")[0] for name, _ in rows])
        self.assertIn("مادة 5 فقرة ثانية", dict(rows)["117 من النص المعدَّل"])

    def test_closing_article_is_the_laws_own_when_a_number_is_lost(self):
        text = "\n".join((
            "المادة الأولى", "يستبدل بنص المادة 25 من القانون رقم 91 لسنة 1975 النص الآتى : يوضع الخريجون فى أقدمية واحدة",
            "المادة الثالثة", "ينشر هذا القانون فى الجريدة الرسمية ويعمل به من اليوم التالى"))
        self.assertEqual(["1", "3"], [name for name, _ in split(text, True)[0]])

    def test_reference_broken_over_two_lines_is_not_a_heading(self):
        text = "مادة 17\nيكون الخصم بقرار من اللجنة المنصوص عليها في\nالمادة (18) أو\nعلى حكم قضائي واجب النفاذ\nمادة 19\nتسرى الأحكام السابقة على الشركات القائمة"
        self.assertEqual(["17", "19"], [name for name, _ in split(text)[0]])

    def test_reference_that_ends_an_article_stays_in_it(self):
        text = "مادة 18 - يصرف هذا المبلغ وفقا للقواعد المنصوص عليها فى البند (8) من المادة (19) .\nمادة 19 - إذا انتهى نشاط المؤمن عليه استحق تعويضا من دفعة واحدة"
        rows = dict(split(text)[0])
        self.assertEqual({"18", "19"}, set(rows))
        self.assertTrue(rows["18"].endswith("من المادة (19"), rows["18"])

    def test_article_named_together_with_a_clause_of_another_is_a_reference(self):
        text = "المادة الأولى\nيستبدل بنص المادة 6 النص الآتى :\nيصدر قرار بالخطط\nالمادة الثانية\nيضاف بند جديد إلى المادة 3 وفقرة ثانية إلى المادة 25 من القانون رقم 148 لسنة 1959 نصهما الآتى :\nمادة 3 - بند رابعا : أعمال الدفاع\nمادة 25 - فقرة ثانية : يعاقب كل من يخالف\nالمادة الثالثة\nينشر هذا القانون"
        rows = dict(split(text, changes=True)[0])
        self.assertEqual(["1", "2", "3 من النص المعدَّل", "25 من النص المعدَّل", "3"], list(rows))
        self.assertIn("وفقرة ثانية إلى المادة 25 من القانون", rows["2"])

    def test_a_law_that_also_amends_another_is_an_amending_law(self):
        self.assertTrue(amending("قانون رقم 61 لسنة 1981 بزيادة المعاشات وتعديل بعض أحكام قوانين التأمين الاجتماعى"))
        self.assertTrue(amending("القانون رقم 61 لسنة 2016 بشأن مد مدة الدورة النقابية وتعديل بعض أحكام القانون رقم 35 لسنة 1976 بإصدار قانون النقابات العمالية."))
        self.assertTrue(amending("قانون رقم 136 لسنة 2010 بتعديل بعض أحكام القانون رقم 28 لسنة 1981 بإصدار قانون الطيران المدنى"))
        self.assertFalse(amending("قانون رقم 1 لسنة 2000 بإصدار قانون تنظيم بعض أوضاع التقاضى وتعديل بعض أحكام قانون آخر"))
        self.assertFalse(amending("قانون رقم 93 لسنة 2015 بإنشاء بعض المحاكم الابتدائية وتعديل مسمى واختصاص بعض المحاكم"))

    def test_article_named_after_replaced_by_the_text_is_a_reference(self):
        text = "( المادة الرابعة )\nيستبدل بنص المادة 5 - بند ط/1 من قانون التأمين النص الآتى :\nالأجر الأساسى ويقصد به ما يحصل عليه\n( المادة الخامسة )\nينشر هذا القانون"
        rows = dict(split("( المادة الأولى )\nتزاد المعاشات المستحقة قبل هذا التاريخ\n( المادة الثانية )\nيضاف لمعاش الأجر المتغير مبلغ آخر\n( المادة الثالثة )\nيراعى فى شأن العلاوة الخاصة ما يلى\n" + text, changes=True)[0])
        self.assertEqual(["1", "2", "3", "4", "5"], list(rows))
        self.assertIn("المادة 5 - بند ط/1 من قانون", rows["4"])

    def test_a_preposition_never_ends_an_article(self):
        text = "مادة 22 - يجوز إلغاء هذه الاتفاقية بخلاف سبب القوة القاهرة المشار إليها فى\nالمادة 23 من هذه الاتفاقية بعد إنذار المقاول\nمادة 23 - تعفى الهيئة من المسئولية بسبب القوة القاهرة"
        rows = dict(split(text)[0])
        self.assertEqual(["22", "23"], list(rows))
        self.assertTrue(rows["22"].endswith("بعد إنذار المقاول"), rows["22"])
        rows = dict(split("مادة 56 - مع عدم الإخلال بما هو منصوص عليه في المادة (57) تنشأ دور الحضانة\nمادة 57 - تهدف رياض الأطفال إلى تنمية الطفل")[0])
        self.assertTrue(rows["56"].endswith("تنشأ دور الحضانة"), rows["56"])

    def test_bis_after_a_number_in_brackets_is_part_of_the_name(self):
        rows = split("مادة (3) مكررًا:\nيشترط للقيد إيداع تأمين نقدى\nمادة (35) مكررًا (1) :\nفى حالة ثبوت ارتكاب قائد المركبة حادثا\nمادة (6):\nيجوز للوزير المختص وقف القيد", True)[0]
        self.assertEqual(["3 مكررًا", "35 مكررًا 1", "6"], [r[0].replace(" من النص المعدَّل", "") for r in rows])
        self.assertTrue(rows[0][1].startswith("يشترط للقيد"), rows[0][1])

    def test_a_chapter_named_after_a_preposition_is_a_reference(self):
        body = "مع عدم الإخلال بالأحكام الخاصة بدور الحضانة المنصوص عليها في\nالباب الثالث، تعتبر روضة أطفال كل مؤسسة تربوية للأطفال قائمة بذاتها"
        self.assertEqual(body, without_heading(body))

    def test_the_attache_in_a_salary_table_is_not_an_annex(self):
        self.assertFalse(scan_annex_head("ملحق | 396-960 | 108 | 24"))
        self.assertTrue(scan_annex_head("ملحق رقم 1"))

    def test_a_long_agreement_does_not_hide_the_articles_of_its_law(self):
        clause = "بند 1-1 : يقبل طرفا هذه الاتفاقية كافة نصوص الشروط العامة المطبقة على اتفاقيات قروض التنمية . "
        text = "(المادة الأولى)\nالموافقة على الاتفاقية الموقعة بين جمهورية مصر العربية وهيئة التنمية الدولية\n(المادة الثانية)\nينشر هذا القرار فى الجريدة الرسمية ويعمل به من تاريخ صدوره\nصدر برئاسة الجمهورية فى 19 رجب سنة 1399 (14 يونيه سنة 1979)\nأنور السادات\nاتفاقية قرض تنمية\n(مادة 1)\n" + (clause * 10 + "\n") * 15
        law, rows = scan_annexes(text, "")
        self.assertEqual(["1", "2"], [r[0] for r in law_pieces(law, "", False)[0] if r[3] == 1])
        self.assertTrue(rows and rows[0][1].startswith("اتفاقية قرض تنمية"))

    def test_a_reference_broken_by_a_misprint_is_not_a_heading(self):
        text = "(المادة الأولى)\nيستمر الضباط فى الخدمة استثناء من أحكام المادة 2؛ من القانون رقم 90 لسنة 1975 المشار إليه\n(المادة الثانية)\nيقوم الضباط بتقديم المشورة فى الموضوعات العسكرية"
        self.assertEqual(["1", "2"], [k for k, _ in split(text)[0]])

    def test_a_law_that_only_changes_another_is_known_by_its_articles(self):
        close = "ينشر هذا القانون فى الجريدة الرسمية ويعمل به من تاريخ نشره"
        text = f"(المادة الأولى)\nيستبدل بنص المادة 20 من القانون رقم 25 لسنة 1929 النص الآتى :\nمادة 20 - ينتهى حق حضانة النساء ببلوغ الصغير أو الصغيرة سن الخامسة عشرة\n(المادة الثانية)\n{close}"
        self.assertTrue(changes_only(text))
        self.assertEqual(["1", f"20 {QUOTED}", "2"], [r[0] for r in law_pieces(text, "", False)[0]])
        issued = f"(المادة الأولى)\nيعمل بأحكام القانون المرافق ولا تضاف درجات إلى المجموع الكلى للطالب\n(المادة الثانية)\n{close}\nمادة 1 - تنشأ هيئة عامة تتبع الوزير المختص\nمادة 2 - يكون للهيئة مجلس إدارة"
        self.assertFalse(changes_only(issued))

    def test_a_title_in_the_words_of_the_first_article_does_not_hide_the_articles(self):
        words = "الموافقة على اتفاق قرض بين حكومتى جمهورية مصر العربية والولايات المتحدة الأمريكية بخصوص مشروع الميناء"
        text = f"بشأن {words}\n" + "وعلى القانون رقم 72 لسنة 1976 بتفويض رئيس الجمهورية بإصدار قرارات لها قوة القانون\n" * 6 + f"(المادة الأولى)\n{words}\n(المادة الثانية)\nينشر هذا القرار فى الجريدة الرسمية وتكون له قوة القانون"
        self.assertEqual(["1", "2"], [r[0] for r in law_pieces(text, "", False)[0] if r[3] == 1])

    def test_an_article_named_for_what_it_concerns_is_a_reference(self):
        text = "(المادة الأولى)\nيشجع كل طرف الاستثمارات فى أراضيه طبقا لتشريعه\n(المادة الثانية)\nيكون التحويل هو المحدد فى المادة 3 المتعلقة بحصول التصفية الكلية أو الجزئية\n(المادة الثالثة)\nيأذن الطرفان فى تحويل الأرباح الصافية والفوائد"
        self.assertEqual(["1", "2", "3"], [k for k, _ in split(text)[0]])

    def test_the_laws_own_article_after_a_quoted_text_is_not_a_quoted_article(self):
        text = "مادة 1 - يستبدل بنص المادة 8 من القانون رقم 220 لسنة 1959 المشار إليه النص الآتى\nمادة 2 - تتولى القوات البحرية الإشراف على التدريب البحرى اللازم للطلبة\nمادة 3 - على وزير الحربية تنفيذ هذا القانون ويعمل به من تاريخ نشره"
        self.assertEqual(["1", "2", "3"], [k for k, _ in split(text, True)[0]])
        quoted = "مادة 1 - يستبدل بنص المادة 2 من القانون رقم 220 لسنة 1959 المشار إليه النص الآتى\nمادة 2 - تتولى القوات البحرية الإشراف على التدريب البحرى اللازم للطلبة\nمادة 2 - ينشر هذا القانون فى الجريدة الرسمية"
        self.assertEqual(["1", f"2 {QUOTED}", "2"], [k for k, _ in split(quoted, True)[0]])

    def test_two_articles_with_the_same_words_are_both_kept(self):
        text = "\n".join(f"مادة {n} - {b}" for n, b in ((1, "تحدد الضريبة سنويا على أساس صافى الربح"), (2, "يعفى من الضريبة صغار الممولين"), (3, "تحدد الضريبة سنويا على أساس صافى الربح")))
        self.assertEqual(["1", "2", "3"], [r[0] for r in law_pieces(text, "", False)[0]])
        heading = "\n".join(["مادة 1 - يرخص لوزير التجارة والصناعة فى التعاقد مع الشركة لاستغلال خامات المنجنيز"] + [f"مادة {n}\nعقد استغلال معادن" for n in (2, 3, 4)])
        self.assertEqual(["1", "2"], [r[0] for r in law_pieces(heading, "", False)[0]])

    def test_two_texts_under_one_number_are_both_kept(self):
        first, second = "يجوز للجمعية أن تنضم أو تشارك أو تتعاون مع جهة أخرى بعد موافقة الوزير المختص بذلك", "يشترط لمنح الجمعيات ترخيصا بجمع التبرعات عدم وجود مخالفات مالية أو إدارية"
        rows = number_once([("1", second), ("1", first), ("1", first[:50]), ("2", "نص")])
        self.assertEqual({"1": first, "2": "نص", "مقطع (المادة 1، موضع 2)": second}, rows)

    def test_a_number_cut_by_the_publisher(self):
        self.assertEqual(("98 ب مكررًا", "يعاقب"), whole_number("98", "/ ب مكررًا): يعاقب"))
        self.assertEqual(("9 مكرراً 1", "1- بالنسبة"), whole_number("9 مكرراً", "1) 1- بالنسبة"))
        self.assertEqual(("5", "1) أن يكون"), whole_number("5", "1) أن يكون"))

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
        for text, by in (
            ("ملغاة .", ""), ("ملغي(٩)", ""), ("ملغاه.(26)", ""), ("يعمل به إعتباراً من 10 / 07 / 1961\nملغاة", ""),
            ("ملغاة. بالقانون رقم 68 لسنة 1951", "القانون رقم 68 لسنة 1951"), ("حذفت بمقتضى القانون رقم 4 لسنة 1955 (2).", "القانون رقم 4 لسنة 1955"),
            ("(ملغاة بالمادة الرابعة من قانون الاستثمار رقم 230 لسنة 1989)(3)", "المادة الرابعة من قانون الاستثمار رقم 230 لسنة 1989"),
        ):
            self.assertEqual(versions(text), ("", REPEALED, "", by), text)
        for text in ("ملغاه . ملغاه . وللممول طلب استرداد المبالغ المسددة", "ألغيت المادة 240 من قانون العقوبات.", "تعتبر الرخصة ملغاة إذا لم تؤد الضرائب", "يحكم بالمصادرة.\nملغاة"):
            self.assertEqual(versions(text)[1], 1, text)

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
        for text, items in {
            "المادة 98 (أ) مكررًا من قانون العقوبات": ["98 أ مكررًا"],
            "المادة 98 من قانون العقوبات": ["98"],
            "المادة 102 (أ) من قانون العقوبات": ["102 أ"],
            "المادة 316 مكررا ثانيا من قانون العقوبات": ["316 مكررًا ثانيًا أ", "316 مكرراً ثانياً ب"],
            "المادة 18 مكررا ثالثا من المرسوم بقانون 25 لسنة 1929": ["18 مكرراً ثالثاً"],
            "المادة ٣٨ مكررا (2) من القانون 117 لسنة 1958": ["38 مكررًا 2"],
            "المواد 5 و6 من القانون 117 لسنة 1958": ["5", "6"],
        }.items():
            self.assertCountEqual(items, [a["item"] for _, a in named(laws, text, None)], text)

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

    def test_a_word_is_found_however_it_is_joined(self):
        self.assertEqual({root(w) for w in ["التقادم", "بالتقادم", "وتقادم", "للتقادم"]}, {"تقادم"})
        self.assertEqual(root("الشفعه"), root("بالشفعه"))
        self.assertEqual(root("131"), "131")

    def test_everyday_words_never_change_the_rest_of_the_question(self):
        self.assertEqual(plain("موكلتي عايزة نفقة المتعة، جوزها رافض"), "موكلتي عايزة نفقة المتعة، زوجها رافض")

    def test_every_signposted_article_is_held_and_in_force(self):
        laws = db("statutes.db")
        for says, articles, *_ in SIGNS:
            re.compile(says)
            for name in articles:
                edition, item = name.split(":", 1)
                row = laws.execute("select a.whole,e.status from article a join edition e on e.id=a.edition where edition=? and item=?", (edition, item)).fetchall()
                self.assertEqual(len(row), 1, name)
                self.assertIn(row[0]["whole"], (1, 2), name)
                self.assertIn(row[0]["status"], ("ساري", "ساري ومعدل"), name)

    def test_a_named_concept_brings_its_governing_article(self):
        got = lambda text: {(s["title"].split(" رقم ")[0], s["number"]) for s in ask(text)["sources"] if s["kind"] == "تشريع"}
        self.assertIn(("القانون", "20"), {(t[:7], n) for t, n in got("زوجة تطلب خلع وحضانة الأطفال ونفقة")})
        self.assertIn(("قانون التجارة", "534"), got("شيك بدون رصيد صادر من شركة، مسئولية الموقع"))
        self.assertIn(("قانون العقوبات", "341"), got("متهم بتبديد منقولات الزوجية بموجب قائمة منقولات"))
        self.assertNotIn(("قانون الطفل", "94"), got("مسئولية حارس الأشياء عن الضرر الذي تحدثه الآلات الميكانيكية"))

    def test_questions_outside_the_concept_index_still_find_their_article(self):
        import retrieval_score

        one, found, stray = retrieval_score.score(ROOT, name="retrieval_fresh.json")
        self.assertGreaterEqual(one, 18)  # of 30; the reader before the root index and the law-coherence weight found 17

    def test_disputes_with_the_administration_find_their_own_law(self):
        import retrieval_score
        import rulings_score

        one, _, stray = retrieval_score.score(ROOT, name="retrieval_admin.json")
        self.assertEqual(one, 12)
        self.assertLessEqual(stray, 6)
        some, on, shown = rulings_score.score(ROOT, name="retrieval_admin.json")
        self.assertGreaterEqual(some, 11)
        self.assertGreaterEqual(on / shown, 0.85)

    def test_a_ruling_is_filed_under_the_court_whose_bench_gave_it(self):
        db = sqlite3.connect((ROOT / "rulings.db").resolve().as_uri() + "?mode=ro", uri=True)
        # Published under a title that names no court; its bench sat in the Council of State.
        self.assertEqual([r[0] for r in db.execute("select court from hearing where appeal=1196 and year=50 and day='2016-01-02'")], ["المحكمة الإدارية العليا"])
        office = "select count(*), sum(h.court<>'المحكمة الإدارية العليا'), sum(instr(p.body, char(65533))>0) from hearing h join passage p on p.eid=h.eid where p.support='المكتب الفني لمجلس الدولة'"
        count, elsewhere, unread = db.execute(office).fetchone()
        self.assertGreater(count, 1000)
        self.assertEqual((elsewhere, unread), (0, 0))  # no passage keeps a letter the file could not give
        db.close()

    def test_most_returned_rulings_are_on_the_subject(self):
        import rulings_score

        some, on, shown = rulings_score.score(ROOT)
        self.assertGreaterEqual(some, 63)  # of 66 questions
        self.assertGreaterEqual(on / shown, 0.83)  # 0.77 before the root index, the weights and the rulings of 1994 to 2018

    def test_headings_split(self):
        rows, _ = split("مادة 1\nنص المادة الأولى من القانون هنا\nمادة 2\nنص المادة الثانية من القانون هنا")
        self.assertEqual([r[0] for r in rows], ["1", "2"])


if __name__ == "__main__":
    unittest.main()
