import sqlite3

import pytest

from ingest import book_key
from pilot import Sample, quota_assignment
from segments import principles
from sources import arabic_date, court_issue, parse_article, title_key
from storage import Store
from taxonomy import taxons


# Missing year, invalid calendar days, Arabic numbers, other courts and joined sessions.
@pytest.mark.parametrize(
    "title,expected",
    [
        ("الطعن ١٢ لسنة ٥٠ ق جلسة ٢٩ / ٢ / ١٩٨٠", (12, 50, "1980-02-29")),
        ("الطعن 12 لسنة 50 ق جلسة 29/2/1981", None),
        ("الطعن 12 لسنة 50 ق جلسة 1/2/1981 إدارية عليا", None),
        ("الطعن 1 لسنة 3 ق جلسة 3/4/1999 تمييز دبي", None),
        ("الطعن 1 لسنة 70 ق جلسة 1/5/2009 رجال القضاء", None),
        ("الطعن 23 ق جلسة 1/4/2001", None),
        ("", None),
    ],
)
def test_identity_is_not_inferred_from_partial_or_foreign_headings(title, expected):
    assert title_key(title) == expected


@pytest.mark.parametrize(
    "number,month,reason",
    [("١٢", "يونيو", ""), ("١٢", "يوليو", "تاريخ"), ("١٣", "يونيو", "الرقم")],
)
def test_body_must_agree_with_title(number, month, reason):
    body = (
        f"جلسة ٣ من {month} سنة ٢٠٠٢ الطعن رقم {number} لسنة ٧٠ القضائية "
        + "موضوع الطعن. " * 40
    )
    row = [
        "https://ahmedazimelgamel.blogspot.com/example",
        "الطعن 12 لسنة 70 ق جلسة 3/6/2002",
        body,
        ["نقض مدني"],
    ]
    item, issue = parse_article(row)
    assert issue.startswith(reason) if reason else not issue
    assert item.kind == "extract"


def test_numeric_court_label_requires_all_three_values():
    record = {"title": None, "date_label": "٨ — ١٠ — ١٩٥١ ( الطعن رقم ٣٣٣ س ٢١ ق )"}
    assert not court_issue((333, 21, "1951-10-08"), record)
    assert court_issue((333, 21, "1951-10-09"), record)
    assert arabic_date("جلسة أول مارس سنة ٢٠٠٠") == "2000-03-01"


def test_book_page_does_not_mix_judicial_requests_and_appeals():
    header = "جلسة ٣ من فبراير سنة ٢٠٠٠ الطعن رقم ١٢ لسنة ٦٤ القضائية"
    assert book_key(header) == (12, 64, "2000-02-03")
    assert not book_key(header + " رجال القضاء")


def test_rule_boundaries_avoid_appending_the_statement_of_facts():
    text = (
        "الطعن رقم ١٢ لسنة ٦٤ القضائية ١ - "
        + "المبدأ الأول " * 8
        + "٢ - "
        + "المبدأ الثاني " * 7
        + "الوقائع اتهمت النيابة العامة"
    )
    chunks = principles(text)
    assert len(chunks) == 2
    assert all(c in text and "الوقائع" not in c for c in chunks)


def test_multiple_topics_count_once_and_never_force_an_unrelated_quota():
    case = Sample(1, 1, "جنائي", "reasons", "نص", ("مخدرات", "سرقة وتزوير"))
    assert len(quota_assignment([case])) == 1
    assert not any(
        t == "مخدرات" for _, t in taxons("عقد إيجار يتعلق بجريمة مخدرات", "مدني")
    )


def test_unique_entry_allows_multiple_days_but_rejects_reimport():
    s = Store(":memory:")
    try:
        for d in ["2003-03-12", "2003-03-14"]:
            s.add("LibraryEntry", 12, 70, d, "مدني", "غير رسمي", 0, "")
        with pytest.raises(sqlite3.IntegrityError):
            s.add("LibraryEntry", 12, 70, "2003-03-12", "مدني", "غير رسمي", 0, "")
    finally:
        s.db.close()
