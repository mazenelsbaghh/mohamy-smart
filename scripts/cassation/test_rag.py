import pytest

from rag_overlap import locate
from rag_rules import contextual_risk, safe_span
from rag_search import same_passage
from rag_vectors import key
from rag_words import clean


@pytest.mark.parametrize(
    "a,b", [("٢٤٣", "243"), ("تَفتيش", "تفتيش"), ("قَضاءُ", "قضاء"), ("قضائيّة", "قضائيه")]
)
def test_input_only_normalized(a, b):
    assert clean(a) == clean(b)
    assert key(a) != key(b)


@pytest.mark.parametrize(
    "wrong", ["المتهم بريء غدا", "المتهم غير بريء", "المتهم بريء يوم 13"]
)
def test_full_word_match_does_not_remove_condition(wrong):
    assert locate("المتهم بريء يوم ١٢", wrong) is None


def test_parallel_source_span():
    text = "في الحكم «تَفتيش المنزل ١٢» انتهى"
    lo, hi = locate(text, "تفتيش المنزل 12")
    assert text[lo:hi] == "تَفتيش المنزل ١٢"


@pytest.mark.parametrize(
    "trail",
    ["، إلا إذا قام مانع", " بشرط ثبوت العلم", " ما لم ينص القانون على غير ذلك"],
)
def test_exception_not_detached(trail):
    text = "من المقرر أن المحكمة تستخلص من وقائع الدعوى الأدلة التي تطمئن إليها وتبني عليها قضاءها في حدود سلطتها التقديرية"
    assert not safe_span(text + trail, 0, len(text))


def test_mid_sentence():
    body = "لم يرد في صحيفته المقدمة لمحكمة الموضوع ما يفيد اعتراضه على أدلة الإثبات"
    assert contextual_risk(body, (body.index("لمحكمة"), len(body), None, "mined"))


@pytest.mark.parametrize(
    "field,change",
    [("year", 1), ("quote", "عبارة مصطنعة"), ("approved", True), ("day", "2022-02-04")],
)
def test_tampering(field, change):
    row = {
        "level": "quote",
        "year": 82,
        "day": "2017-06-08",
        "quote": "النص",
        "approved": False,
    }
    assert same_passage(row, row.copy())
    assert not same_passage(row, dict(row, **{field: change}))
    assert not same_passage({"level": "summary"}, {"level": "summary"})
