"""Build one isolated-worker executable with each submission in its own namespace."""
from pathlib import Path
import re
import shutil
import subprocess

out = Path("build/players")
out.mkdir(exist_ok=True)
for old in out.glob("Bot_*.cs"):
    old.unlink()

def record(match):
    # The archive uses positional records for table entries, including
    # tuple-style deconstruction. Generate the equivalent C# 9 members.
    name, args = match.groups()
    args = re.sub(r"//.*", "", args)
    fields = [arg.strip().split() for arg in args.split(",")]
    props = " ".join(f"public {t} {k} {{get;set;}}" for t,k in fields)
    init = " ".join(f"this.{k}={k};" for _,k in fields)
    outputs = ", ".join(f"out {t} {k}" for t,k in fields)
    copy = " ".join(f"{k}=this.{k};" for _,k in fields)
    return f"struct {name} {{ {props} public {name}({args}) {{ {init} }} public void Deconstruct({outputs}) {{ {copy} }} }}"

def compatible(id, src):
    # The desktop adapters below run only in the GUI. Keep the archive and
    # competition harness intact. Fail loudly if a source assumption changes.
    repairs = {
        # Vector<int> only has four lanes on ARM, but these tables have eight entries.
        143: ("Vector<int> fileScores = new(filescore), GetPieceValue = new(pieceValues);",
              "int[] fileScores = filescore, GetPieceValue = pieceValues;"),
        # The table in the published source is a quarter of its indexed size.
        321: ("board.ZobristKey & (0xFFFFFF)", "board.ZobristKey & (ulong)(TranspositionTable.Length - 1)"),
        # The archive comments out the only call populating BestMoves along with Debug.WriteLine.
        366: ("//Debug.WriteLine(MinMax(board, 1, true, board.IsWhiteToMove ? -1000000 : 1000000, 0));",
              "MinMax(board, 1, true, board.IsWhiteToMove ? -1000000 : 1000000, 0);"),
        # This iterative search checks for negative time, but API.Timer clamps at zero.
        # Return its own root choice on timeout instead of searching to depth 30.
        437: ("miniMax(board, depth, weAreWhite ? 1 : -1, -infinity + 10, infinity - 10, getPieceValues(board) * (weAreWhite ? 1 : -1), 0, timer);",
              "try { miniMax(board, depth, weAreWhite ? 1 : -1, -infinity + 10, infinity - 10, getPieceValues(board) * (weAreWhite ? 1 : -1), 0, timer); } catch (TimeoutException) { break; }"),
        # All root moves can tie at the lower bound on saturating float-to-int runtimes.
        611: ("int bestValue = -30000;", "int bestValue = int.MinValue;"),
    }
    if id in repairs:
        old, new = repairs[id]
        if src.count(old) != 1:
            raise ValueError(f"Review desktop adapter for Bot_{id}")
        src = src.replace(old, new)
    if id == 437:
        src = src.replace("if (board.IsRepeatedPosition()) return 0;",
            "if (timer.MillisecondsElapsedThisTurn > timer.MillisecondsRemaining / 30 + timer.IncrementMilliseconds / 2) throw new TimeoutException();\n        if (board.IsRepeatedPosition()) return 0;")
    # New numeric interfaces added double.Abs, ambiguous with Math.Abs.
    if id in (302,303):
        src = re.sub(r"(?<![.\w])(Abs|Max)\(", r"System.Math.\1(", src)
    if shutil.which("dotnet"):
        return src
    src = re.sub(r"record struct (\w+)\(([\s\S]*?)\);", record, src)
    src = re.sub(r"TargetSquare\.Rank: ([0-9 or]+)", r"TargetSquare: { Rank: \1 }", src)
    # Lower C# 10 struct initializers for the local C# 9 compiler.
    structs = {463:"ValueAndMove",118:"EntiryX",119:"TTEntry",272:"SearchInfo_",
               630:"Transposition",293:"TotalEval",583:"Transposition",520:"Node"}
    if id in structs:
        name = structs[id]
        start = src.index("struct " + name)
        end = src.index("public " + name + "(", start)
        if id == 630:
            start = src.index("public Move move;", start)
            end = src.index("}", start)
        fields = re.sub(r" = (?:Move.NullMove|0|false|-\d+|new Node\[0\])(?=[;,])", "", src[start:end])
        src = src[:start] + fields + src[end:]
        src = src.replace(f"public {name}() {{ }}", "")
        if id == 520:
            src = src.replace("this.move = Move;", "this = default; children = new Node[0]; this.move = Move;")
        if id == 293:
            src = re.sub(r"public TotalEval\(\)\s*\{\s*\}", "", src)
            src = src.replace("new TotalEval()", "new TotalEval(0)")
            src = re.sub(r"(public TotalEval\([^)]*\)\s*\{)",r"\1 this = default; mate_in = -1;",src)
    for bot, name in [(101,"AttackDefendingBitboards"),(126,"MoveOption"),(192,"ScoredMoveList"),(208,"MyMove")]:
        if id == bot:
            src = src.replace(f"public {name}()", f"public {name}(bool initialize)")
            src = src.replace(f"new {name}()", f"new {name}(true)")
            src = src.replace("ScoredMoveList scoredMoves = new();", "ScoredMoveList scoredMoves = new(true);")
    # Spell out delegates, tuple locals and struct copies inferred by C# 10.
    edits = {
        141: [("(moves, int score)", "int score; (moves, score)")],
        222: [("entry with { key", "new TT_Entry { key")],
        230: [("var GetPieceBitboard =", "System.Func<PieceType,bool,ulong> GetPieceBitboard ="),
              ("var GetNumberOfSetBits =", "System.Func<ulong,int> GetNumberOfSetBits =")],
        314: [("var HistEntry = (Move move)", "ref int HistEntry(Move move)")],
        360: [("(var currentScore,", "int currentScore; (currentScore,")],
        372: [("(Move bestRetort, score)", "Move bestRetort; (bestRetort, score)")],
        420: [("var activate =", "System.Func<float,float> activate =")],
        499: [("(int depth, bestmoveRoot, var historyHeuristic)",
               "int depth; int[,,] historyHeuristic; (depth, bestmoveRoot, historyHeuristic)")],
        522: [("var sorter =", "System.Func<Move,double> sorter =")],
        579: [("var GetPieces =", "System.Func<PieceType,bool,PieceList> GetPieces =")],
        620: [("(var move, node)", "Move move; (move, node)")],
    }
    edits[157] = edits[158] = [("var MaterialScoreForPiece =", "System.Func<PieceType,int> MaterialScoreForPiece ="),
                                ("var FlushMobilityScore =", "System.Func<int> FlushMobilityScore ="),
                                ("var AddDefenders =", "System.Action<PieceType> AddDefenders =")]
    if id == 397:
        src = src.replace("object binop_factory", "F binop_factory")
        src = re.sub(r"(\{ 0x\w+, )\(object x\) =>", r"\1(F)(x =>", src)
        src = re.sub(r"(\(F\)\(x =>.*?)( ?\},\n)", r"\1)\2", src, flags=re.S)
    else:
        for old, new in edits.get(id, []):
            src = src.replace(old, new)
    # The local compiler supports C# 9, before file-scoped namespaces.
    src = src.replace(f"namespace auto_Bot_{id};", f"namespace auto_Bot_{id} {{")
    return src + "\n}\n"

for path in sorted(Path("../Bots").glob("Bot_*.cs")):
    id = int(path.stem[4:])
    (out / path.name).write_text(compatible(id, path.read_text(encoding="utf-8-sig")))

if shutil.which("dotnet"):
    subprocess.run(["dotnet","build","gui/Worker.csproj","-c","Release","-o","build/worker"],check=True)
else:
    runtime = Path(Path("build/runtime.path").read_text().strip())
    compiler = Path(Path("build/compiler.path").read_text().strip()) / "csc.exe"
    files = sorted(Path("build/challenge").glob("*.cs"))
    files[files.index(Path("build/challenge/API_Move.cs"))] = Path("build/CompatMove.cs")
    subprocess.run(["build/host", compiler, "-noconfig", "-nostdlib+", "-optimize+", "-nologo",
                    "-nullable:annotations", "-warn:0", "-unsafe+", "-main:BotWorker",
                    "-out:build/Chess-Challenge.dll",
                    *["-r:" + str(f) for f in sorted(runtime.glob("*.dll"))],
                    *files, *sorted(out.glob("*.cs")), "gui/BotWorker.cs"],check=True)
