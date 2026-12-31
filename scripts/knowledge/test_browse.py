import json
import unittest
from pathlib import Path

import browse

LIBRARY = Path(__file__).resolve().parents[2] / "output/legal-library"


@unittest.skipUnless((LIBRARY / "rulings.db").exists(), "needs the built library")
class FullLists(unittest.TestCase):
    def ask(self, **request):
        return json.loads(json.dumps(browse.answer(LIBRARY, request)))

    def test_every_law_in_force_can_be_reached_and_opened(self):
        seen, start = set(), 0
        while items := (page := self.ask(every="laws", start=start))["items"]:
            seen |= {i["id"] for i in items}
            start += len(items)
        self.assertEqual(len(seen), page["total"])
        self.assertEqual(sum(page["groups"].values()), page["total"])
        self.assertEqual(self.ask(every="laws")["items"][0]["id"], "civil")
        for law in self.ask(every="laws", start=600)["items"]:
            self.assertEqual(self.ask(law=law["id"])["total"], law["size"])

    def test_repealed_laws_are_not_listed(self):
        db = browse.connect(LIBRARY / "statutes.db")
        number, year = db.execute(
            f"select number,year from edition where status='ملغي' and number<>'' and not exists(select 1 from edition o where o.number=edition.number and o.year=edition.year and o.status in {browse.FORCE}) limit 1"
        ).fetchone()
        self.assertEqual(self.ask(every="laws", find=f"{number} {year}")["total"], 0)

    def test_rulings_are_filtered_and_newest_first(self):
        page = self.ask(every="rulings", court="محكمة النقض", branch="جنائي", year=2020)
        days = [i["title"].rsplit(" ", 1)[1] for i in page["items"]]
        self.assertTrue(days and all(d.startswith("2020-") for d in days))
        self.assertEqual(days, sorted(days, reverse=True))
        self.assertTrue(all("نقض جنائي" in i["title"] for i in page["items"]))

    def test_the_word_typed_comes_before_words_of_the_same_root(self):
        self.assertTrue(all("عربون" in "".join(i["marks"]) for i in self.ask(every="rulings", find="العربون")["items"][:10]))

    def test_a_case_is_found_by_its_number(self):
        self.assertIn("618 لسنة 70", self.ask(every="rulings", find="الطعن 618 لسنة 70")["items"][0]["title"])

    def test_search_marks_do_not_break_the_query(self):
        for text in ('" OR *', "'; drop", "NEAR(", "-" * 200):
            self.ask(every="rulings", find=text)
            self.ask(every="laws", find=text)

    def cited(self, text):
        return [(s["label"], s["link"], s["place"]) for s in self.ask(cited=text)]

    def test_every_reference_the_app_writes_leads_to_its_source(self):
        step = json.dumps({"output": {"legalTexts": [{"lawName": "القانون المدني رقم 131 لسنة 1948", "articleNumber": "466"}],
                                      "text": "<p>«نص» (قانون المرافعات المدنية والتجارية رقم 13 لسنة 1968، المادة 3)</p>",
                                      "cassationRulings": [{"court": "محكمة النقض", "appealNumber": "243", "judicialYear": "28", "sessionDate": "1963-03-14"}]}}, ensure_ascii=True)  # fmt: skip
        labels, links, places = zip(*self.cited(step))
        self.assertEqual(labels, ("القانون المدني رقم 131 لسنة 1948، المادة 466", "قانون المرافعات المدنية والتجارية رقم 13 لسنة 1968، المادة 3", "نقض مدني، الطعن رقم 243 لسنة 28 ق، جلسة 1963-03-14"))
        self.assertTrue(all(link.startswith("https://") for link in links))
        self.assertEqual(places[0], "laws/civil?item=466")

    def test_a_reference_in_a_sentence_leads_to_its_source(self):
        self.assertEqual([c[0] for c in self.cited("تنص المادة 163 من القانون المدني على التعويض، والمادة 59 من قانون الخدمة المدنية رقم 81 لسنة 2016")],
                         ["القانون المدني رقم 131 لسنة 1948، المادة 163", "قانون الخدمة المدنية رقم 81 لسنة 2016، المادة 59"])  # fmt: skip
        self.assertIn("المحكمة الإدارية العليا", self.cited("(المحكمة الإدارية العليا، الطعن رقم 2495 لسنة 49 ق، جلسة 2002-10-28)")[0][0])

    def test_no_source_is_guessed(self):
        for text in ("القضية رقم 123 لسنة 45 مدني جزئي", "الطعن رقم 243 لسنة 28 ق، جلسة 1999-01-01", "البند 5 من العقد", "(المادة 466) وقانون المرافعات", "", "{broken"):
            self.assertEqual(self.cited(text), [], text)


if __name__ == "__main__":
    unittest.main()
