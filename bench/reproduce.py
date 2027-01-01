"""Rerun saved match configurations without overwriting the evidence."""
import json
from pathlib import Path
import subprocess
import sys

out = Path("build/reproduced")
out.mkdir(exist_ok=True)
files = [Path(arg) for arg in sys.argv[1:]] or sorted(Path("results").glob("bot-*.txt"))
for file in files:
    header, *record = file.read_text().splitlines()
    args = json.loads(header.removeprefix("# "))
    engine = args["engine"]
    # Both historical names refer to revision three in the original logs.
    if engine == "build/final" or file.name == "deep-614.txt":
        engine = "build/v3"
    print(file, flush=True)
    control = ["--clock", args["clock"]] if args["clock"] else ["--nodes", str(args["nodes"])]
    subprocess.run([
        sys.executable, "bench/match.py", args["opponent"], "--engine", engine,
        "--start", str(args["start"]), "--pairs", str(args["pairs"]),
        "--jobs", str(args["jobs"]), "--out", out / file.name, *control,
    ], check=True)
    actual = (out / file.name).read_text().splitlines()[1:]
    if not args["clock"]:
        diff = sum(a != b for a, b in zip(record, actual))
        if diff or len(actual) != len(record):
            raise SystemExit(f"{file}: differing games ({diff}), inspect {out / file.name}")
        print("All games matched move for move.", flush=True)
