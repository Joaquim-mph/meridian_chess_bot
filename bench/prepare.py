"""Prepare a headless build of the tournament API and three local submissions."""
import io
import re
import sys
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REV = "859910f51f13c532865e9bf545020db143665dc7"
cache = ROOT / "build/challenge"
cache.mkdir(exist_ok=True, parents=True)
if not (cache / "Result_Arbiter.cs").exists():
    url = "https://codeload.github.com/SebLague/Chess-Challenge/zip/" + REV
    with urllib.request.urlopen(url) as response:
        archive = zipfile.ZipFile(io.BytesIO(response.read()))
    for path in archive.namelist():
        if path.endswith("/LICENSE"):
            (cache / "LICENSE").write_bytes(archive.read(path))
        if path.endswith(".cs") and any(prefix in path for prefix in (
            "/src/API/", "/src/Framework/Chess/", "/src/Framework/Application/Helpers/API Helpers/"
        )):
            name = "_".join(path.split("/")[-2:]).replace(" ", "")
            (cache / name).write_bytes(archive.read(path))

if "--api-only" in sys.argv:
    sys.exit(0)

generated = ROOT / "build/bots"
generated.mkdir(exist_ok=True)
for bot, method, update in [
    (614, "Negamax", None),
    (514, "Search", "rootBestMove = move;"),
    (498, "AlphaBeta", "bestMove = ttMove;"),
]:
    src = (ROOT.parent / f"Bots/Bot_{bot}.cs").read_text(encoding="utf-8-sig")
    # C# 9 compatibility. The classes have distinct names.
    src = src.replace(f"namespace auto_Bot_{bot};", "")
    original = src
    signature = rf"(int {method}\([^)]*\)\s*\{{)"
    src, hits = re.subn(signature, r"\1\n            Budget.Visit();", src)
    assert hits == 1
    if update:
        # These bots return the best root move so far on timeout. Capture
        # updates without changing the scope of a preceding unbraced 'if'.
        assert src.count(update) == 1
        src = src.replace(update, "{ " + update + " Budget.Best = " + update.split()[0] + "; }")
    else:
        # Distinguish both intended timeouts from unexpected exceptions.
        src = src.replace("throw new Exception();", "throw new Budget.Stop();")
        src, hits = re.subn(r"catch\s*\{", "catch (Budget.Stop) {", src)
        assert hits == 1
    (generated / f"Bot_{bot}.cs").write_text(
        "#if CLOCK\n" + original + "\n#else\n" + src + "\n#endif\n"
    )
