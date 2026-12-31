"""Feed SAN games and opening partitions to the optimizer, in a stable order."""
import json
import re
from pathlib import Path

archive = Path(__file__).resolve().parents[2] / "Knockout"
for entry in json.loads((archive / "Openings.json").read_text()):
    print(*entry["moves"])
for file in sorted(archive.glob("*/Games/*/*.txt")):
    game = file.read_text(encoding="utf-8-sig")
    result = re.search(r'\[Result "(.*?)"\]', game)[1]
    line = game[game.index("1. "):].split()
    moves = [m for m in line if not m.endswith(".") and m != result]
    print({"1-0": 1, "0-1": 0, "1/2-1/2": 0.5}[result], *moves)
