"""Optional integration check. Ask each bundled challenge player for one move."""
import concurrent.futures
from pathlib import Path
import subprocess
import argparse
import tempfile

worker = Path("build/Meridian.app/Contents/Resources/worker").resolve()
path = worker / "dotnet.path"
command = [path.read_text() if path.exists() else worker / "host", worker / "Chess-Challenge.dll"]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--seconds",type=int,default=3,help="time on each game clock")
parser.add_argument("bots",nargs="*")
args = parser.parse_args()
ms = args.seconds * 1000
ids = args.bots or subprocess.check_output(command + ["--list"], text=True).splitlines()
start = f"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1||{ms} {ms} {ms} 0\n"
legal = {f"{f}2{f}{n}" for f in "abcdefgh" for n in "34"} | {"b1a3","b1c3","g1f3","g1h3"}

def check(bot):
    try:
        with tempfile.TemporaryDirectory() as cwd:
            result = subprocess.run(command + [bot], input=start, text=True, timeout=args.seconds,
                                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, cwd=cwd)
            last = (result.stdout.splitlines() or ["exited"])[-1]
            return bot, None if last.removeprefix("bestmove ") in legal else last
    except subprocess.TimeoutExpired:
        return bot, f"over {args.seconds} seconds"

failures = 0
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    for n, (bot, error) in enumerate(pool.map(check, ids), 1):
        if error:
            print(f"Bot {bot}  {error}", flush=True)
            failures += 1
        if n % 100 == 0:
            print(f"Checked {n} of {len(ids)}", flush=True)
print(f"{len(ids)-failures} of {len(ids)} returned a legal opening move within {args.seconds} seconds")
raise SystemExit(bool(failures))
