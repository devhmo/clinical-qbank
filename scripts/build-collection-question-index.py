"""Generate the lightweight question indexes declared in the collection catalog."""
import json
from pathlib import Path

BANKS = Path(__file__).resolve().parents[1] / "dist" / "banks"

for bank in json.loads((BANKS / "catalog.json").read_text(encoding="utf-8")):
    if "questionIndex" not in bank:
        continue
    index = {}
    for topic in bank["topics"]:
        source = BANKS / bank["id"] / (topic["id"] + ".json")
        rows = json.loads(source.read_text(encoding="utf-8"))
        if len(rows) != topic["count"]:
            raise ValueError(f"Question count does not match catalog: {source}")
        index[topic["id"]] = [str(row["id"]) for row in rows]
    ids = [question for group in index.values() for question in group]
    if len(ids) != bank["count"] or len(ids) != len(set(ids)):
        raise ValueError(f"Collection count or question IDs are invalid: {bank['id']}")
    if bank.get("taxonomy"):
        topics = json.loads((BANKS / bank["taxonomy"]).read_text(encoding="utf-8"))
        classified_ids = [str(question) for topic in topics for question in topic["questions"]]
        if sorted(classified_ids) != sorted(ids):
            raise ValueError(f"Topic classification does not match collection: {bank['id']}")
    (BANKS / bank["questionIndex"]).write_text(
        json.dumps(index, separators=(",", ":")) + "\n", encoding="utf-8"
    )
