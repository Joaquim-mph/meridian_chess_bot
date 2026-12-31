"""Exercise the actual protocol, including a stop while search is active."""
import subprocess
import time


def send(line):
    print(line, file=engine.stdin, flush=True)


def read(prefix):
    lines = []
    for line in engine.stdout:
        lines.append(line.strip())
        assert "invalid position" not in line
        if line.startswith(prefix):
            return lines
    raise AssertionError(lines)


with subprocess.Popen(["build/meridian"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as engine:
    send("uci")
    read("uciok")
    send("setoption name Hash value 4")
    send("isready")
    read("readyok")
    send("position startpos moves e2e4 e7e5")
    send("perft 1")
    assert read("nodes")[-1] == "nodes 29"
    send("go nodes 12345")
    search = read("bestmove")
    assert search[-2].startswith("info nodes 12345 ")
    assert search[-1] != "bestmove 0000"
    send("ucinewgame")
    send("go nodes 12345")
    assert read("bestmove")[-1] == search[-1]
    send("position startpos moves f2f3 e7e5 g2g4")
    send("go depth 4")
    assert read("bestmove")[-1] == "bestmove d8h4"
    send("position fen 7k/6Q1/5K2/8/8/8/8/8 b - - 100 50")
    send("go depth 1")
    assert read("bestmove")[-1] == "bestmove 0000"
    send("position startpos")
    send("setoption name Threads value 3")
    send("go infinite")
    read("info depth 3 ")
    send("isready")
    read("readyok")
    send("stop")
    assert read("bestmove")[-1] != "bestmove 0000"
    start = time.monotonic()
    send("go wtime 500 btime 500 winc 20 binc 20")
    assert read("bestmove")[-1] != "bestmove 0000"
    assert time.monotonic() - start < 1
    send("setoption name Threads value 1")
    send("position startpos")
    send("go movetime 40")
    assert read("bestmove")[-1] != "bestmove 0000"
    send("quit")
    assert engine.wait(timeout=3) == 0
print("UCI checks passed")
