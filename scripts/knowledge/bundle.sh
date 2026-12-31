#!/bin/bash
# Everything the app needs to read the library, in one folder: the two databases, the model and the reader.
#   scripts/knowledge/bundle.sh <new folder>
# The server mounts it read-only. LegalKnowledge__Data is the folder, LegalKnowledge__Reader is reader/knowledge/retrieve_all.py in it.
set -euo pipefail
cd "$(dirname "$0")/../.."
to="$1"; from=output/legal-library
test ! -e "$to" || { echo "$to already exists" >&2; exit 1; }
mkdir -p "$to/model" "$to/reader/knowledge" "$to/reader/cassation"
for db in statutes rulings; do
  test ! -s "$from/$db.db-wal" || { echo "$db.db is still being written" >&2; exit 1; }
  cp "$from/$db.db" "$to/"
done
cp "$from"/model/{tokenizer.json,model_qint8_avx512_vnni.onnx} "$to/model/"
cp scripts/knowledge/{retrieve_all,retrieve,references,articles,browse}.py scripts/knowledge/{signposts,topics,cards}.json "$to/reader/knowledge/"
cp scripts/cassation/{rag_words,rag_vectors,rag_search}.py scripts/cassation/requirements-rag.txt "$to/reader/cassation/"
(cd "$to" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 shasum -a 256 > SHA256SUMS)
chmod -R a+rX "$to"
du -sh "$to"
