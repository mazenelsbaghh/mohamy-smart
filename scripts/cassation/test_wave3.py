import pytest
import requests

from assess import qualification
from evidence3 import court_file, detailed, digest_rows
from harvest import fetch, init, record
from library3 import admission
from named_books import parse_heading
from sources import Evidence

K = (47, 20, "1950-02-07")
U = "https://docs.google.com/document/d/example/edit"
TITLE = "موسوعة النقض الجنائي"


def test_exact_office_volume_is_retained_with_verbatim_paragraph():
    block = [
        "الطعن رقم ٠٠٤٧ لسنة ٢٠ مكتب فنى ٠١ صفحة رقم ٣١٥",
        "بتاريخ 07-02-1950",
        "الموضوع : نقض",
        "الموضوع الفرعي : أثر الحكم",
        "فقرة رقم : 2",
        "صياغة تجريبية من الكتاب. " * 5,
        "( الطعن رقم 47 سنة 20 ق ، جلسة 1950/2/7 )",
    ]
    doc, problem, quote = parse_heading(block, TITLE, U)
    assert doc.identity == K and not problem
    assert quote == block[5] and quote in doc.text
    assert doc.page.startswith("315") and doc.page.endswith("فقرة 2")
    block[-1] = "( الطعن رقم 48 سنة 20 ق ، جلسة 1950/2/7 )"
    assert "تعارض" in parse_heading(block, TITLE, U)[1]


def test_adjacent_digest_records_never_share_text():
    raw = (
        "الطعن رقم ٤٧ لسنة ٢٠ ق – جلسة ٧ / ٢ / ١٩٥٠ "
        + "المقطع الأول " * 9
        + "الطعن رقم ٥٢ لسنة ٢٠ ق – جلسة ٨ / ٢ / ١٩٥٠ "
        + "المقطع الثاني " * 9
    )
    first, second = list(
        digest_rows(("https://sadaalqanun.com/test", raw, "الأحكام الجنائية"))
    )
    assert first[0].identity == K and "الثاني" not in first[0].text
    assert (
        second[0].identity == (52, 20, "1950-02-08") and "الأول" not in second[0].text
    )


def test_official_index_date_without_document_date_match_is_not_evidence():
    data = {
        "doc": {
            "id": 3,
            "court": "محكمة النقض",
            "date_label": "٧ — ٢ — ١٩٥٠ — الطعن رقم ٤٧ س ٢٠ ق",
            "title": None,
            "decision_date": "1950-02-08",
            "summary_ar": "ملخص تجريبي",
            "start_page": 2,
            "subject_keywords": "",
            "cited_articles": "",
        },
        "book": {"title": "أحكام المواد الجنائية"},
    }
    assert not list(court_file(data))
    data["doc"]["decision_date"] = K[2]
    assert next(iter(court_file(data)))[0].identity == K


def test_different_dates_in_article_and_detail_quarantined():
    data = [
        "https://mksegypt.org/ar/court-of-cassation-rulings/1",
        "جلسة 8 من فبراير سنة 1950 الطعن رقم 47 لسنة 20 القضائية",
        "الطعن رقم 47 لسنة 20 بتاريخ 07-02-1950",
    ]
    assert "اختلاف" in next(iter(detailed(data, [K])))[1]


def test_two_copies_of_same_publication_do_not_corroborate_each_other():
    a = (1, "https://www.laweg.net/one", "reasons", "abc", "1", "a")
    for b in [
        (2, "https://maalem-alqanoon.github.io/a", "reasons", "def", "1", "b"),
        (3, "https://mksegypt.org/x", "reasons", "xyz", "1", "a"),
    ]:
        assert qualification(a, [a, b], {})[0] == "isolated"
    court = (
        4,
        "https://cc.gov.eg/heritage/documents/4",
        "official_index",
        "zzz",
        "2",
        "c",
    )
    assert qualification(a, [a, court], {})[::2] == ("supported", 4)


def test_same_number_different_session_is_not_silently_promoted():
    a = Evidence(K, TITLE, U, "جنائي", "فقرة أولى", "extract")
    b = Evidence(
        K, "مجموعة ثانية", "https://www.laweg.net/1", "جنائي", "قراءة أخرى", "reasons"
    )
    items = [(a, "", ""), (b, "", "")]
    assert admission(K, items, {K[:2]})[0] == "hold"
    assert admission(K, items, set())[0] == "add"


@pytest.mark.parametrize(
    "statuses,count,final",
    [
        ([403], 1, "blocked-403"),
        ([429], 1, "blocked-429"),
        ([503, 502, 504, 500], 4, "unavailable-500"),
        ([500, 200], 2, "ok"),
    ],
)
def test_retry_budget_persisted_after_reopening_database(
    tmp_path, monkeypatch, statuses, count, final
):
    url = "https://cc.gov.eg/heritage/documents/42"

    def get(*args, **kwargs):
        response = requests.Response()
        response.status_code = statuses.pop(0)
        response._content = b"test"
        return response

    monkeypatch.setattr("time.sleep", lambda x: None)
    db = init(tmp_path)
    record(db, url, "fetching")
    with requests.Session() as s:
        monkeypatch.setattr(s, "get", get)
        assert fetch(db, s, url)[1] == final
    db.close()
    db = init(tmp_path)
    assert db.execute("select attempts from jobs").fetchone()[0] == count
    assert db.execute("select count(*) from history").fetchone()[0] == count
    db.close()


def test_official_book_and_document_with_same_id_are_separate(tmp_path):
    from harvest import stored

    root = "https://cc.gov.eg/heritage/"
    assert stored(tmp_path, root + "books/49") == tmp_path / "cc" / "books-49.json"
    assert (
        stored(tmp_path, root + "documents/49") == tmp_path / "cc" / "documents-49.json"
    )


def test_index_matching_requires_year_branch_page_and_singular_appeal():
    from volume_match import lines

    title = "سنة المكتب الفني 6 جنائي"
    row = "الطعن 413 لسنة 24 ق جلسة 4/ 10/ 1954 مكتب فني 6 ج 1 ق 1 ص 1"
    assert list(lines(title, row)) == [((413, 24, "1954-10-04"), "جنائي", 6, 1, row)]
    assert not list(lines(title, row.replace("فني 6", "فني 7")))
    assert not list(lines(title, row.replace("الطعن", "الطلب")))
    assert not list(lines(title, row.replace("413", "413 و415")))
    assert not list(lines(title, row[:-4]))
    assert not list(lines(title + " مدني", row))


def test_archive_links_restrict_destinations():
    from archive_links import canonical

    assert (
        canonical("http://ahmedazimelgamel.blogspot.ae/2013/04/2.html")
        == "https://ahmedazimelgamel.blogspot.com/2013/04/2.html"
    )
    assert not canonical("http://outside.invalid/2013/04/2.html")
