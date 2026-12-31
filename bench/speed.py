"""Compare fixed-work throughput and report a deterministic move fingerprint."""
import argparse
import json
import subprocess
import time
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("engine", nargs="?", default="build/meridian")
parser.add_argument("--nodes", type=int, default=100000)
args = parser.parse_args()
openings = json.loads(Path("../Knockout/Openings.json").read_text())
positions = ["startpos moves " + " ".join(o["moves"]) for o in openings[:8]] + [
    "fen r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
    "fen 8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1",
    "fen 3r2k1/4pp2/1p3bpp/p1pP4/8/P3BP2/1P3P1P/2R3K1 w - - 1 30",
    "fen r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10",
]

with subprocess.Popen([args.engine], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as p:
    total = 0
    seconds = 0
    depths = []
    moves = []
    for position in positions:
        print(f"ucinewgame\nposition {position}\nisready", file=p.stdin, flush=True)
        assert p.stdout.readline().strip() == "readyok"
        t = time.perf_counter()
        print("go nodes", args.nodes, file=p.stdin, flush=True)
        for line in p.stdout:
            if line.startswith("info depth"):
                d = int(line.split()[2])
            if line.startswith("info nodes"):
                total += int(line.split()[2])
            if line.startswith("bestmove"):
                seconds += time.perf_counter() - t
                depths.append(d)
                moves.append(line.split()[1])
                break
    print(total, "nodes", round(total/seconds), "nps", round(sum(depths)/len(depths),2), "mean depth")
    print(*moves)
    print("quit", file=p.stdin, flush=True)
