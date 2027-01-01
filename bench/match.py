"""Paired matches using the official referee. Run from Meridian/."""
import argparse
import collections
import concurrent.futures
import json
import math
import os
from pathlib import Path
import shlex
import statistics
import subprocess


def summarize(lines):
    games = [line.split() for line in lines]
    pairs = collections.defaultdict(dict)
    for index, side, result, reason, *moves in games:
        assert side not in pairs[index] and side in ("0", "1")
        pairs[index][side] = {"W": 1, "D": 0.5, "L": 0}[result]
    scores = [sum(pair.values()) / 2 for pair in pairs.values() if len(pair) == 2]
    assert len(scores) * 2 == len(games)
    wdl = collections.Counter(row[2] for row in games)
    print(len(games), "games", *(f"{wdl[x]}{x}" for x in "WDL"),
          f"{statistics.mean(scores):.1%}", end=" ")
    if len(scores) > 1:
        se = statistics.stdev(scores) / math.sqrt(len(scores))
        print(f"(paired SE {se:.1%})", end=" ")
        # Transform the opening-level score interval, keeping colors paired.
        p = statistics.mean(scores)
        lo, hi = p - 1.96 * se, p + 1.96 * se
        if 0 < lo < hi < 1:
            def elo(x):
                return 400 * math.log10(x / (1 - x))
            print(f"{elo(p):+.0f} Elo (approx. 95% {elo(lo):+.0f} to {elo(hi):+.0f})", end=" ")
    print(dict(collections.Counter(row[3] for row in games)))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("opponent", help="614, 514, 498, or UCI executable")
    parser.add_argument("--engine", default="build/meridian")
    parser.add_argument("--start", type=int, default=384)
    parser.add_argument("--pairs", type=int, default=32)
    parser.add_argument("--jobs", type=int, default=1)
    parser.add_argument("--nodes", type=int, default=10000)
    parser.add_argument("--clock", help="milliseconds+increment, overrides nodes")
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    openings = json.loads(Path("../Knockout/Openings.json").read_text())
    if not 0 <= args.start < args.start + args.pairs <= len(openings):
        parser.error("invalid opening range")
    if not 1 <= args.jobs <= args.pairs:
        parser.error("invalid job count")
    initial = inc = 0
    if args.clock:
        initial, inc = map(int, args.clock.split("+"))
        args.nodes = 0
    indices = range(args.start, args.start + args.pairs)
    config = "Clock" if args.clock else "Release"
    sdk = Path(f"bench/bin/{config}/net8.0/Arena.dll")
    local = "build/Clock.dll" if args.clock else "build/Arena.dll"
    default = f"dotnet {sdk}" if sdk.exists() else f"build/host {local}"
    arena = shlex.split(os.getenv("ARENA", default))
    cmd = arena + [args.engine, args.opponent, str(args.nodes), str(initial), str(inc)]
    def batch(indices):
        text = "".join(f"{i} " + " ".join(openings[i]["moves"]) + "\n" for i in indices)
        data = subprocess.run(cmd, input=text, stdout=subprocess.PIPE, text=True, check=True)
        lines = data.stdout.splitlines()
        assert len(lines) == len(indices) * 2
        return lines
    with concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
        chunks = pool.map(batch, [indices[i::args.jobs] for i in range(args.jobs)])
        lines = sorted(sum(chunks, []), key=lambda s: tuple(map(int,s.split()[:2])))
    summarize(lines)
    with Path(args.out).open("w") as output:
        print("#", json.dumps(vars(args), sort_keys=True), file=output)
        for line in lines:
            print(line, file=output)


if __name__ == "__main__":
    main()
