from pathlib import Path

import pytest

from bar_sessions import defects, hearing, terminal
from book_sessions import concerns, locate_terminal
from followup import CHECK, EXTRA, VOLUME, classify, unique
from scanned_sessions import read_headers


def test_distinct_sessions_and_joint_appeals():
    result = read_headers(["18 3,4 65 20020214", "23 3/65,5/66 - 20020314"])
    assert result[18] == [(3, 65, "2002-02-14"), (4, 65, "2002-02-14")]
    assert result[23] == [(3, 65, "2002-03-14"), (5, 66, "2002-03-14")]
    for line in ("18 3 65 20020214", "19 1 34 19890229"):
        with pytest.raises(ValueError):
            read_headers(["18 3 65 20020214", line])


def test_printed_pages():
    for k, count in ((59, 134), (60, 121)):
        heads = read_headers(
            Path(__file__).with_name(f"printed-{k}.txt").read_text().splitlines()
        )
        assert len(heads) == count
        assert all(a > 0 and y > 0 for items in heads.values() for a, y, d in items)


def test_duplicate_publication_keeps_original():
    base = [1, 7, 18, "1951-08-01", "مدني", VOLUME] + [""] * 14
    other = base.copy()
    other[12] = "books/59.pdf#page=35"
    distinct = base.copy()
    distinct[3] = "1951-08-02"
    result = unique([base, other, distinct])
    assert len(result) == 2 and result[0][18] == other[12] and not base[18]
    other[5] = CHECK
    with pytest.raises(ValueError):
        unique([base, other])


def test_hold_unverified_and_interim():
    assert classify(None, 59, 34, "")[0] == EXTRA
    assert classify(None, 9, 1219, "خارج الفهرس")[0] == CHECK
    assert classify(123, 60, 423, "")[0] == CHECK
    assert classify(123, 59, 23, "وقائع")[0] == CHECK
    assert classify(123, 59, 23, "")[0] == VOLUME
    assert classify(123, 34, 23, "")[0] == CHECK


def test_hearing_not_publication_date():
    assert hearing(" قضائية جلسة 25 / 11 / 2020") == "2020-11-25"
    assert not hearing(" قضائية نشر في 25 / 11 / 2020")
    assert not hearing(" قضائية جلسة 31/02/2020")
    assert "المنطوق" in defects("محكمة النقض الوقائع حيث ان الطعن يتعين نقض الحكم")
    assert not terminal("حكمت المحكمة بقبول الدعوي ثم طعن المتهم بطريق النقض")
    assert terminal(
        "لذلك نقضت المحكمة الحكم المطعون فيه واحالت القضية الي محكمة الاستئناف"
    )


def test_no_missing_or_ambiguous_last_page():
    order = "حكمت المحكمة بقبول الطعن"
    assert locate_terminal([order, order], 1, 3) is None
    assert locate_terminal(["لم يثبت"], 1, 2) is None
    assert concerns([""], 1, None)
    assert concerns([order], 1, 1)
