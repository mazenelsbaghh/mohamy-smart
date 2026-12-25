import pytest

from expansion import book_extracts, citation, law_problem, report_spans


@pytest.mark.parametrize("date", ["١٢ / ٦ / ٢٠٠٢", "2002/6/12", "12 من يونيو سنة 2002"])
def test_detail_header_requires_exact_case_and_date(date):
    raw = f"أحكام النقض - المكتب الفني - جنائى جلسة {date} الطعن رقم ٧ لسنة ٧٠ القضائية"
    assert law_problem((7, 70, "2002-06-12"), "جنائي", raw) == ""
    assert "تعارض" in law_problem((8, 70, "2002-06-12"), "جنائي", raw)
    assert "تعارض" in law_problem((7, 70, "2002-06-13"), "جنائي", raw)
    assert "الفرع" in law_problem((7, 70, "2002-06-12"), "مدني", raw)


@pytest.mark.parametrize(
    "label", ["المحكمة الدستورية العليا", "الطلب رقم 4", "الطعن رقم 7 لسنة 70 ق"]
)
def test_insufficient_or_excluded_headers_cannot_pass(label):
    assert law_problem((7, 70, "2002-06-12"), "مدني", label)


def test_shared_summary_preserves_first_letter_and_both_citations():
    text = "الموجز " + "تفاصيل المبدأ كما وردت بالكتاب. " * 4
    page = f"مقدمة\n{text}\n( الطعن رقم 3180لسنة 80ق – جلسة ) 2011/6/9\n( الطعن رقم 1917لسنة 82ق – جلسة ) 2013/1/16"
    rows = list(book_extracts(page))
    assert [k for k, _, _ in rows] == [
        (3180, 80, "2011-06-09"),
        (1917, 82, "2013-01-16"),
    ]
    assert rows[0][1] == rows[1][1] == text.strip()
    assert "1917" not in rows[0][2]


def test_bad_reference_blocks_adoption_by_later_valid_case():
    bad = "الطعن رقم 7 لسنة 85 ق جلسة 2018/2/30"
    assert citation(bad) is None
    assert not list(
        book_extracts(
            "الموجز "
            + "مبدأ تجريبي " * 20
            + "\n"
            + bad
            + "\nالطعن رقم 8 لسنة 85 ق جلسة 2018/3/15"
        )
    )


def test_no_excerpt_from_unbounded_first_paragraph():
    line = "الطعن رقم 9 لسنة 60 ق جلسة 1994/3/15"
    page = "بقية كلام سابق من صفحة مختلفة " * 6 + "\n" + line
    assert not list(book_extracts(page, True))


def test_adjacent_judgments_on_same_day_do_not_bleed():
    start = "جلسة 12 من يونيو سنة 2002 برئاسة القاضي الطعن رقم 7 لسنة 70 القضائية"
    continuation = (
        "جلسة 12 من يونيو سنة 2002 المحكمة بعد الاطلاع على الأوراق "
        + "تسبيب " * 100
        + " رفض الطعن"
    )
    next_panel = "جلسة 12 من يونيو سنة 2002 برئاسة القاضي حكم آخر"
    spans = list(report_spans([start, continuation, next_panel]))
    assert spans == [((7, 70, "2002-06-12"), 1, 2, start + "\n" + continuation)]


def test_unknown_branch_requires_same_pdf_page_as_primary(tmp_path):
    from expansion import save_book_extracts
    from storage import Store

    store = Store(tmp_path / "book.db")
    try:
        k = (7, 70, "2002-06-12")
        eid = store.add("LibraryEntry", *k, "", "", 0, "")
        store.entries[k] = (eid, "")
        url = "https://example.org/law.pdf"
        store.reference(eid, "كتاب", url + "#page=1", "primary", "1")
        page = "الموجز " + "نص تجريبي " * 10 + "\nالطعن رقم 7 لسنة 70 ق جلسة 12/6/2002"
        assert save_book_extracts(store, "كتاب", url, [page, page], False, "مدني") == 1
        assert store.db.execute(
            "SELECT SourcePage FROM ReferenceLink WHERE SourceRole='extract'"
        ).fetchall() == [("1",)]
        assert store.db.execute("SELECT SourceUrl FROM ReviewQueue").fetchall() == [
            (url + "#page=2",)
        ]
        assert store.db.execute("SELECT Branch FROM LibraryEntry").fetchone() == ("",)
    finally:
        store.db.close()
