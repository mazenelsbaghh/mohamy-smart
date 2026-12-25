import pytest

from principle_rules import (
    CORRUPT,
    OUTSIDE,
    RULE,
    SPECIFIC,
    SUMMARY,
    Reasons,
    classify,
    trim_heading,
)

TEXT = "من المقرر أن المرجع في تقدير الأقوال هو المحكمة التي تنظر الدعوى في الحدود التي رسمها القانون لها"


@pytest.mark.parametrize("heading", ["المحكمــة بعد الاطلاع", "الوقائع اتهمت النيابة"])
def test_clip_only_the_verified_start_of_the_next_heading(heading):
    body = TEXT + " . " + heading
    quote = TEXT + " . ا"
    assert trim_heading(body, (17, quote, 0, len(quote)))[1:] == (
        TEXT + " .",
        0,
        len(TEXT) + 2,
    )


def test_single_letter_not_followed_by_a_heading_stays_untouched():
    fragment = "ملحق ا"
    part = (1, fragment, 0, len(fragment))
    assert trim_heading(fragment + " يتعلق بالقيد", part) == part


def test_reject_bad_source_offsets_instead_of_repairing_by_inference():
    with pytest.raises(ValueError):
        trim_heading(TEXT, (1, TEXT, 1, len(TEXT) + 1))


@pytest.mark.parametrize(
    ("quote", "expected"),
    [
        ("١ - " + TEXT, RULE),
        ("تمسك الطاعن بأنه " + TEXT, OUTSIDE),
        ("لما كان الحكم المطعون فيه قد خالف ما " + TEXT, SPECIFIC),
        ("الدليل. حجية الإقرار. مؤداه .", SUMMARY),
        (TEXT + " ...", CORRUPT),
    ],
)
def test_separate_legal_form_from_narrative(quote, expected):
    assert classify(quote) == expected


@pytest.mark.parametrize("extra", ["لم ", "ليس ", "عدم ", "غير ", ""])
def test_quotation_in_heading_or_after_negation_is_not_a_match(extra):
    body = TEXT + " الوقائع ... المحكمة بعد الاطلاع " + extra + TEXT
    candidate = Reasons.from_body(2, body)
    if extra:
        assert candidate.match(TEXT) is None
    else:
        assert candidate.match("٢ - " + TEXT + ".") == (2, body.rfind(TEXT), len(body))


def test_editorial_text_is_excluded_even_when_duplicated_before_reasons():
    body = TEXT + " " + TEXT + " المحكمة بعد الاطلاع قررت المحكمة عبارة أخرى"
    assert Reasons.from_body(2, body).match(TEXT) is None
