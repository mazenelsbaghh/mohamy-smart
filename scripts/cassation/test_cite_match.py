import pytest

from cite_match import Section, correct_header

SENTENCE = "من المقرر أن ما يتصل بتقدير الدليل في الدعوى أمر يرجع إلى قاضي الموضوع متى التزم في ذلك حدود القانون"
HEADER = "جلسة 31 من مارس سنة 1982 الطعن رقم 867 لسنة 52 القضائية "


def publication(body):
    return {
        "appeal": 867,
        "year": 52,
        "day": "1982-03-31",
        "kind": "reasons",
        "trust": "supported",
        "body": body,
        "url": "https://www.laweg.net/example",
    }


@pytest.mark.parametrize(
    "header",
    [
        HEADER.replace("1982", "1981"),
        HEADER.replace("867", "868"),
        HEADER.replace("52", "51"),
        "مجلس الدولة " + HEADER,
        "محكمة التمييز " + HEADER,
        "الطلب رقم ١ لسنة ٢ " + HEADER,
    ],
)
def test_wrong_court_request_or_header_blocks_the_record(header):
    assert not correct_header(publication(header))


@pytest.mark.parametrize(
    ("before", "after"),
    [("ليس ", "."), ("", "، ما لم تتم المراجعة"), ("", "، إلا إذا ثبت العكس")],
)
def test_denial_or_detached_exception_excludes_text(before, after):
    raw = (
        HEADER
        + SENTENCE
        + " المحكمة بعد الاطلاع "
        + before
        + SENTENCE
        + after
        + " تفصيل " * 60
        + " رفض الطعن"
    )
    section = Section.read(publication(raw))
    assert section and section.locate(SENTENCE) is None


def test_spelling_variants_return_the_original_span_inside_reasons_only():
    raw = (
        HEADER
        + SENTENCE
        + " المحكمة بعد الاطلاع "
        + SENTENCE
        + ". "
        + " تفصيل " * 60
        + " رفض الطعن"
    )
    _, lo, hi = Section.read(publication(raw)).locate(SENTENCE.replace("أن", "ان"))
    assert lo > raw.index("المحكمة بعد الاطلاع") and raw[lo:hi] == SENTENCE
