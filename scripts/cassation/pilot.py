"""Assign unique cases to sample quotas. Similarity never implies legal agreement."""

from collections import Counter, defaultdict
from dataclasses import dataclass

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import maximum_bipartite_matching
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics.pairwise import linear_kernel
from sklearn.model_selection import StratifiedGroupKFold

from sources import FULL, digest, normal
from taxonomy import POOLS


@dataclass(frozen=True)
class Sample:
    entry: int
    doc: int
    branch: str
    kind: str
    quote: str
    labels: tuple[str, ...]


def choices(db):
    topics = defaultdict(list)
    for did, tag in db.execute(
        "SELECT DocumentId,Label FROM Classification WHERE Category='موضوع' AND Method='literal' ORDER BY Label"
    ):
        topics[did].append(tag)
    rows = db.execute("""SELECT d.EntryId,d.Id,r.Branch,d.Kind,p.Quote FROM DocumentText d
      JOIN LibraryEntry r ON r.Id=d.EntryId
      JOIN LegalPrinciple p ON d.Id=p.DocumentId
      WHERE d.Kind IN ('reasons','official_summary')
      ORDER BY CASE d.Kind WHEN 'reasons' THEN 0 ELSE 1 END, d.EntryId,d.Id,p.Id""")
    candidates = {}
    for eid, did, br, kind, quote in rows:
        if eid not in candidates:
            candidates[eid] = Sample(eid, did, br, kind, quote, tuple(topics[did]))
    return [c for c in candidates.values() if c.branch]


def quota_assignment(candidates):
    rows = [name for name, (n, _, _) in POOLS.items() for _ in range(n)]
    indices = defaultdict(list)
    for idx, item in enumerate(candidates):
        for t in item.labels:
            indices[t].append(idx)
    edges = [(i, j) for i, t in enumerate(rows) for j in indices[t]]
    if not edges:
        return {}
    graph = csr_matrix(
        (np.ones(len(edges)), tuple(zip(*edges))), shape=(len(rows), len(candidates))
    )
    col = maximum_bipartite_matching(graph, perm_type="column")
    return {candidates[j]: rows[i] for i, j in enumerate(col) if j >= 0}


def select(candidates):
    selected = quota_assignment(candidates)
    for item in sorted(candidates, key=lambda x: not bool(x.labels)):
        if len(selected) >= sum(q[0] for q in POOLS.values()):
            break
        if item not in selected:
            selected[item] = item.labels[0] if item.labels else "أخرى للمراجعة"
    return selected


def model_cohort(db, candidates):
    # The source digest labels the case. Only the separate judicial reasons train the model.
    labels = {
        c.doc: c.labels[0]
        for c in candidates
        if c.kind == "reasons" and len(c.labels) == 1
    }
    counts = Counter(labels.values())
    results = []
    for doc, body in db.execute(
        "SELECT Id,Body FROM DocumentText WHERE Kind='reasons' ORDER BY Id"
    ):
        if doc not in labels or counts[labels[doc]] < 8:
            continue
        text = normal(body)
        m = FULL.search(text)
        if m:
            results.append((doc, text[m.start() :], labels[doc]))
    return results


def predict(store, cohort):
    # Out-of-fold predictions avoid using a judgment's own target or identical text.
    from sklearn.pipeline import make_pipeline

    docs, texts, targets = map(np.asarray, zip(*cohort))
    groups = [digest(t) for t in texts]
    validation = StratifiedGroupKFold(n_splits=4, shuffle=True, random_state=1612)
    matches = 0
    for train, test in validation.split(texts, targets, groups):
        model = make_pipeline(
            TfidfVectorizer(
                ngram_range=(1, 2), max_features=36000, min_df=2, sublinear_tf=True
            ),
            LogisticRegression(class_weight="balanced", max_iter=200, alpha=0.2),
        )
        model.fit(texts[train], targets[train])
        probs = model.predict_proba(texts[test])
        guesses = model.classes_[probs.argmax(axis=1)]
        matches += int((guesses == targets[test]).sum())
        rows = [
            (int(i), "اقتراح آلي", str(t), "tfidf_logistic_oof", float(p))
            for i, t, p in zip(docs[test], guesses, probs.max(axis=1))
        ]
        store.db.executemany("INSERT INTO Classification VALUES(?,?,?,?,?)", rows)
    return {"examples": len(docs), "matches": matches, "labels": len(set(targets))}


def link_similar(store, selected):
    docs = list(selected)
    data = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True).fit_transform(
        normal(x.quote) for x in docs
    )
    scores = linear_kernel(data, data)
    for i, item in enumerate(docs):
        scores[i, i] = 0
        j = int(scores[i].argmax())
        a, b = sorted((item.entry, docs[j].entry))
        if scores[i, j] >= 0.38 and item.branch == docs[j].branch:
            store.db.execute(
                "INSERT OR IGNORE INTO RelatedEntry VALUES(?,?,?,?)",
                (a, b, "تقارب نصي للمراجعة", min(1.0, float(scores[i, j]))),
            )


def summary_for(db, item, topic):
    row = db.execute(
        """SELECT p.Quote FROM LegalPrinciple p JOIN PrincipleNote n ON n.PrincipleId=p.Id
           WHERE p.DocumentId=? AND n.Label=? ORDER BY p.Id LIMIT 1""",
        (item.doc, topic),
    ).fetchone()
    return row[0] if row else item.quote


def pilot(store):
    candidates = choices(store.db)
    selected = select(candidates)
    if len(selected) != 1000:
        raise ValueError(f"Only {len(selected)} qualifying entries")
    for item, t in selected.items():
        store.db.execute(
            "INSERT INTO Pilot VALUES(?,?,?,?,?)",
            (item.entry, item.doc, t, summary_for(store.db, item, t), "pending"),
        )
    link_similar(store, selected)
    return predict(store, model_cohort(store.db, candidates))
