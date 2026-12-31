"""Build both arena configurations with C# 9 and an existing CoreCLR."""
import os
from pathlib import Path
import re
import subprocess
import sys

def locate(variable, cache, filename):
    config = Path("build") / cache
    value = os.getenv(variable) or (config.read_text().strip() if config.exists() else "")
    if not value or not (Path(value) / filename).is_file():
        raise SystemExit(f"Install the .NET 8 SDK or set {variable} to the directory containing {filename}")
    directory = Path(value).resolve()
    config.write_text(str(directory) + "\n")
    return directory


runtime = locate("NET", "runtime.path", "libcoreclr.dylib")
csc = locate("ROSLYN", "compiler.path", "csc.exe") / "csc.exe"
files = sorted(Path("build/challenge").glob("*.cs")) + sorted(Path("build/bots").glob("*.cs"))
# C# 9 always supplies a zeroed default struct. Remove the explicit
# all-zero constructor introduced in C# 10 in a local copy of API.Move.
move = Path("build/challenge/API_Move.cs")
src = re.sub(r"public Move\(\)\s*\{[^}]*\}", "", move.read_text())
compat = Path("build/CompatMove.cs")
compat.write_text(src)
if "--api-only" in sys.argv:
    sys.exit(0)
files[files.index(move)] = compat
for name in ["Arena", "Clock"]:
    target = Path(f"build/{name}.dll")
    stage = Path(f"build/stage/{name}.dll")
    stage.parent.mkdir(exist_ok=True)
    subprocess.run([
        "build/host", csc, "-noconfig", "-nostdlib+", "-optimize+", "-nologo",
        "-nullable:annotations", f"-out:{stage}", "-define:" + name.upper(),
        *["-r:" + str(dll) for dll in sorted(runtime.glob("*.dll"))],
        *files, "bench/Arena.cs"
    ], check=True)
    stage.replace(target)
