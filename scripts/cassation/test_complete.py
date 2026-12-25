import pytest

from collect_complete import metadata
from complete_identity import clean, docket, ending, header, structure
from complete_report import fail
from complete_scan import order_marker


def test_joined_numbers_not_substrings():
    text = clean("الطعن رقم ١٦٨٩٢ / ١٦٤٩٤ لسنة ٨٥ قضائية")
    assert docket(text, 16494, 85)
    assert docket(text, 16892, 85)
    assert not docket(text, 6494, 85)
    assert not docket(text, 16494, 8)


def test_date_must_correspond_to_sitting():
    row = [187, 67, None, None, None, None, "2007-06-01"]
    assert header("الطعن رقم ۱۸۷ لسنة ۶۷ ق جلسة ١ من يونية سنة ٢٠٠٧", row) == (
        True,
        True,
    )
    assert header("الطعن رقم ١٨٧ لسنة ٦٧ ق جلسة ١١ من يونيه سنة ٢٠٠٧", row) == (
        True,
        False,
    )
    assert header("الطعن رقم ١٨٧ لسنة ٦٧ ق جلسة ٢٠٠٧/٦/١", row) == (True, True)


@pytest.mark.parametrize(
    "fragment",
    [
        "مما يتعين معه رفض الطعن",
        "لذلك حكمت المحكمة الابتدائية برفض الدعوى وألزمت الطاعن بالمصروفات",
        "لذلك نقضت المحكمة",
    ],
)
def test_reason_or_lower_court_is_not_final_order(fragment):
    assert not ending(clean(fragment))
    assert not order_marker(fragment)


def test_incomplete_page_and_mismatched_identity():
    text = [
        "الوقائع " + "أقام الخصم الدعوى " * 70,
        "وحيث إن الطعن قد استوفى أوضاعه الشكلية لذلك نقضت المحكمة الحكم المطعون فيه وألزمت الطاعن المصروفات",
    ]
    audit = dict(structure(text), count=2, appeal=False, date=True)
    assert fail(audit, "") == ["رقم الطعن والسنة"]
    assert fail(audit, "header") == []
    assert fail(dict(audit, order=False), "header") == ["المنطوق الصريح"]
    assert fail(dict(audit, **structure(text + [""])), "header")
    assert fail(dict(audit, **structure(text + text)), "header")
    assert fail(audit, "exclude")


def test_wrong_docket_on_publication():
    body = """<div>محكمة النقض رقم الدعوى: ٢٢ السنة القضائية: ٥٥ تاريخ إصدار الوثيقة / الحكم ٢ مارس ١٩٩٠</div><a href="/file/2/download">PDF</a>"""
    assert metadata(body.encode(), (2, 55)) == ("identity", None)
    assert metadata(body.encode(), (22, 55)) == (
        "1990-03-02",
        "https://manshurat.org/file/2/download",
    )
