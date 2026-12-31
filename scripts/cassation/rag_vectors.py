"""Local Arabic retrieval. The encoder sees search text, never changes source text."""

import hashlib

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

WEIGHTS = "model_qint8_avx512_vnni.onnx"
DIGEST = {
    WEIGHTS: "dd476dd0c2514e9b9be83aeb3853fac0763e0bdf4a71645407587d77c48a2d88",
    "tokenizer.json": "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
}
DIM = 384


class Encoder:
    def __init__(self, folder, once=False):
        """`once` drops the word list before the model loads, so a single search needs about half the memory."""
        for name, expected in DIGEST.items():
            with (folder / name).open("rb") as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
                    raise ValueError(name)
        self.tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=160)
        self.tokenizer.enable_padding(
            pad_id=self.tokenizer.token_to_id("<pad>"), pad_token="<pad>"
        )
        self.weights, self.once = str(folder / WEIGHTS), once
        self.session = None if once else self.load()

    def load(self):
        settings = ort.SessionOptions()
        settings.intra_op_num_threads = 5
        return ort.InferenceSession(
            self.weights, settings, providers=["CPUExecutionProvider"]
        )

    def encode(self, phrases):
        tokens = self.tokenizer.encode_batch(phrases)
        ids = np.array([t.ids for t in tokens], dtype=np.int64)
        mask = np.array([t.attention_mask for t in tokens], dtype=np.int64)
        if self.once:
            del tokens, self.tokenizer
        self.session = self.session or self.load()
        hidden = self.session.run(
            None,
            {
                "input_ids": ids,
                "attention_mask": mask,
                "token_type_ids": np.zeros_like(ids),
            },
        )[0]
        pooled = (hidden * mask[:, :, None].astype(np.float32)).sum(axis=1) / mask.sum(
            axis=1, keepdims=True
        )
        return (pooled / np.linalg.norm(pooled, axis=1, keepdims=True)).astype(
            np.float32
        )


def key(text):
    return hashlib.sha256(text.encode()).digest()


def fill_cache(cache, phrases, model):
    cache.execute(
        "CREATE TABLE IF NOT EXISTS vectors(hash blob primary key, embedding blob not null)"
    )
    saved = {h for (h,) in cache.execute("select hash from vectors")}
    pending = sorted(
        {p for p in phrases if key(p) not in saved}, key=lambda p: (len(p), p)
    )
    if not pending:
        return
    encoder = Encoder(model)
    for offset in range(0, len(pending), 24):
        group = pending[offset : offset + 24]
        vectors = encoder.encode(["passage: " + p for p in group])
        cache.executemany(
            "insert into vectors values(?,?)",
            [
                (key(p), v.astype("<f2").tobytes())
                for p, v in zip(group, vectors, strict=True)
            ],
        )
        if offset % 960 == 0:
            cache.commit()
            print("encoded", offset, len(pending), flush=True)
    cache.commit()
