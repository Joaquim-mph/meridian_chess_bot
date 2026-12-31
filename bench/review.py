"""Reanalyse losses and report the biggest evaluation swings, from cold starts."""
import argparse
import subprocess

p = argparse.ArgumentParser()
p.add_argument("file")
p.add_argument("--engine", default="build/meridian")
p.add_argument("--nodes", type=int, default=25000)
p.add_argument("--games", type=int, default=5)
args = p.parse_args()
proc = subprocess.Popen([args.engine], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)


def search(moves):
    print("ucinewgame", file=proc.stdin)
    print("position startpos moves", *moves, file=proc.stdin)
    print("go nodes", args.nodes, file=proc.stdin, flush=True)
    score = 0
    for line in proc.stdout:
        fields = line.split()
        if fields[0] == "bestmove":
            return score, fields[1]
        if "score" in fields:
            i = fields.index("score")
            score = int(fields[i + 2])
            if fields[i + 1] == "mate":
                score = 30000 if score > 0 else -30000
    raise RuntimeError("UCI engine exited")


n = 0
print("opening side ply played alternative before after")
for line in open(args.file):
    if line.startswith("#"):
        continue
    idx, side, result, reason, *moves = line.split()
    if result != "L":
        continue
    errors = []
    for i in range(10 + int(side), len(moves) - 1, 2):
        before, alt = search(moves[:i])
        if before < -450:
            break
        if alt != moves[i]:
            after = -search(moves[:i+1])[0]
            errors.append((before-after, i+1, moves[i], alt, before, after))
    if errors:
        print(idx, side, *max(errors)[1:], flush=True)
    n += 1
    if n >= args.games:
        break
proc.communicate("quit\n")
