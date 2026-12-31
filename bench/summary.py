"""Validate opening pairs, game outcomes and score uncertainty in saved matches."""
from collections import defaultdict
import json
from pathlib import Path
from statistics import mean, stdev

from match import summarize

openings = json.loads(Path("../Knockout/Openings.json").read_text())
groups = defaultdict(lambda: defaultdict(list))
for log in sorted(Path("results").glob("*.txt")):
    header, *lines = log.read_text().splitlines()
    setup = json.loads(header.removeprefix("# "))
    assert len(lines) == 2 * setup["pairs"]
    for j, line in enumerate(lines):
        i, side, result, reason, *moves = line.split()
        assert (int(i), int(side)) == (setup["start"] + j // 2, j % 2)
        assert openings[int(i)]["moves"] == moves[:10]
        if reason.endswith(("IsMated", "Timeout")):
            loser = int(reason.startswith("Black"))
            assert result == ("L" if loser == int(side) else "W")
        else:
            assert result == "D"
            assert reason in {"Repetition", "FiftyMoveRule", "DrawByArbiter",
                              "InsufficientMaterial", "Stalemate"}
        if log.stem.startswith(("bot-", "clock-")):
            groups[log.stem.split("-")[0]][i].append({"W": 1, "D": .5, "L": 0}[result])
    print(log.stem, end=" ")
    summarize(lines)

# Use one observation per opening across opponents and colors.
for name, scores in groups.items():
    samples = [mean(values) for values in scores.values()]
    print(f"{name}: {len(scores)} openings, {mean(samples):.2%}, "
          f"opening-level SE {stdev(samples) / len(samples)**.5:.2%}")
