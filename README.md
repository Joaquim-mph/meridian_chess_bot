# Meridian

A standalone C++20 chess engine for standard chess. The engine includes its own move generator, evaluation, search and king-and-pawn solver. It builds without a chess library, model download or .NET. The match runner and the optional desktop app use the C# tournament framework to run the archived bots.

Revision four scored **68.4%** against the previous engine across 128 paired openings at 16,000 nodes per move. The [optimization report](OPTIMIZATION.md) covers the matches, evaluation training, discarded experiments and reproduction steps.

## Build and play

From this directory, use a C++20 compiler and Make.

```sh
make
./build/meridian
```

Add the executable as a UCI engine in a chess GUI, or send commands over standard input. For example, enter these lines and wait for `bestmove`.

```text
uci
setoption name Hash value 128
setoption name Threads value 4
isready
ucinewgame
position startpos moves e2e4 c7c5
go movetime 3000
```

Use `stop` to interrupt search and `quit` to exit. The default is one thread, 32 MiB of hash and 12 ms of move overhead. The hash size rounds down to a power of two. Up to 16 search threads can share the table. The main thread chooses the move while helpers search staggered depths. A fixed node limit always uses one thread for deterministic comparisons. Use `ucinewgame` to clear learned search history and previous search results.

The engine accepts `position fen`, `go depth`, `go nodes`, `go infinite`, and the UCI clock fields including increments and moves to go. It also accepts `eval` and `perft N`. Pondering, MultiPV and Chess960 are outside this implementation.

## Optional tournament archive

Meridian is independent of Sebastian Lague’s [Tiny Chess Bot Challenge](https://github.com/SebLague/Tiny-Chess-Bot-Challenge-Results). The submissions belong to their respective authors. See the [author list](https://github.com/SebLague/Tiny-Chess-Bot-Challenge-Results/blob/main/Swiss/Results.txt) and [bot sources](https://github.com/SebLague/Tiny-Chess-Bot-Challenge-Results/tree/main/Bots).

The engine and `make test` work on their own. The desktop app, match runner, replay summary, speed test and training scripts expect the original archive one level above this checkout. If you already have `../Bots`, `../Swiss`, `../Knockout` and `../BotMetaData.json` from that archive, skip setup.

For a new checkout, clone the archive first, then clone Meridian inside it. Replace `MERIDIAN_URL` with the repository URL or an absolute path to a Git bundle.

```sh
git clone --depth 1 https://github.com/SebLague/Tiny-Chess-Bot-Challenge-Results.git tournament
git clone MERIDIAN_URL tournament/Meridian
cd tournament/Meridian
```

The GUI and arena compile and run third-party C# code locally. Only run submissions you trust. The generated app contains compiled submissions, so check redistribution rights before sharing it. The [desktop guide](gui/README.md) lists the framework and chess.js licenses.

On macOS, run `make play` here to open the [desktop chessboard](gui/README.md) with independent player selection, clocks, navigation and live analysis. The desktop guide covers dependencies and controls.

Choose [Tournament](gui/README.md#tournament-mode) to benchmark Meridian against the nine strongest archived engines in 90 games. Repeat the event after rebuilding to compare Elo, results and versions, or replay any saved game on the board.

## Check the build

```sh
make test
make replay
python3 bench/speed.py
```

Python 3.10+ is sufficient for the scripts. The tests cover six perft positions, pinned en passant, promotions, stalemate, mate precedence over the fifty-move rule, repetition, the endgame solver, exchange evaluation, hash updates and cached evaluation on seeded random walks. The protocol test also interrupts a parallel search. The replay target checks saved games against Meridian's board, verifies colors, openings and results, and recomputes aggregate scores. The speed test searches twelve positions with fresh history and a fixed node budget.

## Playing design

- [Board](src/board.hpp) combines per-side and per-type bitboards with a square array. Directional half-rays find sliding attacks with bit scans and subtraction. Each branch copies a compact position, updates both full and pawn hashes, and checks king safety. An en passant target enters the repetition key only when a legal capture exists.
- [Search](src/search.cpp) uses iterative deepening, principal variation search, widening aspiration windows and a four-entry bucketed transposition table. Move ordering combines exchange tests, killers, capture history, quiet history, continuation histories one, two and four plies back, estimated gains from quiet moves and attacks by cheaper pieces. The search extends critical moves, reduces late moves and verifies those that raise alpha. It prunes with evaluation margins, null moves, razoring and exchange thresholds. Quiescence includes promotions and full evasions when in check.
- [Evaluation](src/eval.hpp) interpolates middlegame and endgame scores. It considers placement, pawn structure and races, piece mobility, king shelter and pressure, loose pieces and threats. It caches terms that depend only on pawn and king locations. It learns residual score corrections for pawns, piece placement, minor pieces and recent move pairs during search. The weights were fitted to game outcomes and scores from the previous Meridian search.
- [Endgames](src/kpk.hpp) use a generated table for king and pawn against king. With the pawn side normalized to White and files folded, the solver considers 196,608 states. It propagates wins for the pawn side and replies for the defender until reaching a fixed point. There are 111,282 winning states. The table is built before search, with no external files. For bishop and knight against a bare king, a separate heuristic guides the defending king to a corner of the bishop’s color.

See [the revision three benchmark report](BENCHMARKS.md) for results, controls, lessons from the repository engines, tuning and reproduction instructions.
