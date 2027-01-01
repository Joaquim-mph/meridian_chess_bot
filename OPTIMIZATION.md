# Meridian revision four

The new engine scored **175/256** against the original at 16,000 nodes per move. The estimated difference is **+134 Elo** for this matchup and budget, with an approximate 95% interval of +99 to +172. This comparison cannot establish an absolute or tournament rating.

| Match against e44e625 | Opening IDs | W–D–L | Score | Relative Elo |
|---|---|---:|---:|---:|
| [16,000 nodes per move](results/v4.txt) | 384–511 | 136–78–42 | 68.4% | +134 |
| [50,000 nodes per move](results/v4-deep.txt) | 416–447 | 35–21–8 | 71.1% | +156 |
| [1 s + 10 ms per move](results/v4-clock.txt) | 448–487 | 58–17–5 | 83.1% | +277 |

Both engines played each ten-ply opening in both colors, with a fresh game reset, one search thread and 32 MiB hash each. The [referee](bench/Arena.cs) validates moves and determines outcomes using the challenge framework, drawing games still in progress at ply 400. No score adjudication, resignations, external weights or opening lookup. The node tests used five independent workers. The clock test used three concurrent games on the same Apple Silicon machine, with no other benchmarks running. Both sides paid for UCI traffic, rounded up to milliseconds. No timeouts occurred. Clock results depend on scheduling. The three samples overlap, so their scores are reported separately.

[match.py](bench/match.py) computes the standard error over opening-pair means and applies `400 log10(p / (1 − p))` to the score and the endpoints of its approximate normal 95% interval. The openings come from one collection. Pairing controls for color but cannot remove correlations between similar openings. Revision four training and development matches excluded IDs 384–511. We inspected positions from the prior loss report for 384–423. Restricting the primary result to 424–511 gives 92–57–27, or 68.5%.

**Speed.** Four [single-thread runs per binary](results/v4-speed.log) on the same 12 positions, 100,000 nodes per position, gave median throughput of 1.659 → 2.192 million nodes/s (+32.1%). Mean completed depth rose from 10.42 to 10.83 plies. Both executables used Apple Clang with the repository's default C++20 release flags. Depth is selective and work per node varies.

## What changed

- **Search.** The original scored all moves before trying the table move. The picker now tries the generated table move first, preserves a useful move on an upper bound and filters late quiet moves before sorting. It retains possible checks and promotions. In check, it considers king moves, blocks, captures of the checker and en passant before testing legality.
- **Selectivity.** Boychesser adjusts reductions using history, Rigel adjusts pruning when evaluation improves, and Tyrant varies null-move depth with the score margin. Meridian now estimates reduced depth before applying futility and exchange margins, protects the first moves on the principal variation and sometimes searches a surprising reduced result one ply deeper. The stronger null-move experiment failed.
- **Learning during play.** Quiet history adds a four-ply continuation and the average evaluation change after moving a piece to a square. Quiet table cutoffs reinforce the histories. Separate correction tables track non-pawn placement, minor pieces and the preceding pair of moves alongside the original pawn table. This costs about 2.1 MiB more per thread.
- **Evaluation.** The engine scores safe checks, weak squares near the king, hanging pieces, mobility curves, pawn levers and passer paths. It accounts for blockers, the king's ability to catch a runner, connected passers and supporting rooks. Inspired by the two-phase arithmetic in smol.cs and Boychesser, Meridian accumulates two signed 32-bit scores using unsigned 64-bit arithmetic. Tests compare both sums against separate scalar accumulation.
- **Endgames.** In 12 bishop-and-knight endings the original won 6 and the new engine won all 12 within fifty moves, both against the original defender at 8,000 nodes per move. The [test](bench/conversion.mjs) uses chess.js to check moves and mates. The heuristic rewards driving the king toward a corner matching the bishop. Only king and pawn against king has an exact solver.

## Experiments

These 4,392 development games reused openings to screen alternatives. Results measure groups of changes, and small differences are inconclusive. Each row starts at opening zero unless indicated. The final estimate above comes from separate matches.

| Candidate vs control | Nodes per move | W–D–L | Score |
|---|---:|---:|---:|
| Revised selectivity vs original | 4,500 | 100–82–58 | 58.8% |
| Added histories vs selectivity | 4,500 | 118–101–61 | 60.2% |
| Both vs original, from 140 | 7,000 | 121–89–70 | 59.1% |
| Deferred scoring vs eager | 5,000 | 67–65–68 | 49.8% |
| Deeper reductions and singular extensions vs filtered picker | 5,000 | 84–81–91 | 48.6% |
| New hand-set terms vs filtered picker | 4,500 | 112–83–93 | 53.3% |
| Fitted terms vs filtered picker | 4,500 | 140–94–86 | 58.4% |
| Fitted engine vs original, from 160 | 9,000 | 170–75–43 | 72.0% |
| Quiet-move prediction vs fitted engine | 4,500 | 119–85–116 | 50.5% |
| Expected cutoffs and stronger null pruning | 4,500 | 94–113–113 | 47.0% |
| Separate capture stage | 4,500 | 77–93–86 | 48.2% |
| Time allocation by root move effort | 450 ms + 5 ms | 55–86–51 | 51.0% |
| Stronger quiescence pruning | 4,500 | 108–80–100 | 51.4% |
| Extra pawn and origin history | 4,500 | 94–103–91 | 50.5% |
| 40% search labels, weaker regularization | 4,500 | 76–93–119 | 42.5% |
| 88% search labels, weaker regularization | 4,500 | 93–87–108 | 47.4% |

The last eight alternatives used the fitted engine as control and were discarded. A small softmax model predicted quiet moves from attack maps and square features, reducing validation cross-entropy from 3.204 to 2.662. The search overhead and match result did not justify it. The 40% search fit had the best game-result validation loss but played worse. The original time manager remains in use.

The retained [fit](results/v4-training.log) uses every fifth eligible training position from the [original split](BENCHMARKS.md#development-matches). Revision three searched each sample for 5,000 nodes with 2 MiB hash, clearing history between games. Training targets combine 65% logistic search probability (140 cp scale) and 35% game result. Adam starts from the original blended weights plus new priors. Validation on 16,329 positions uses game results alone. Epoch 15 reduced validation loss from 0.52459 to 0.52054. Only the resulting weight table is needed to play.

## Remaining weaknesses

The [first five losses](results/v4-losses.log) show that the selective search can still miss tactical replies. For example, in opening 392 at ply 91 White played g2h1. A cold search of one million nodes after that move found f4g3 and gave White −366 cp. The same budget after a2b3 gave −210 cp. These are Meridian's estimates. The initial 80,000-node alternatives did not all hold up at the higher budget. Longer controls, multiple threads and unrelated opponents still need independent strength testing.

## Verification

A second primary match reproduced all 256 games move for move. The historical revision-three match also reproduced all 144 games. Replay verified 1,400 saved games (190,544 plies) and separately checked the 4,392 development games. The board and UCI tests passed, including the new randomized move filter and packed score checks. The C++ suite also passed under AddressSanitizer and UndefinedBehaviorSanitizer. Repeating the fit from the generated labels reproduced the weight header byte for byte.

## Reproduction

Run from Meridian with the [archive and referee](BENCHMARKS.md#reproduce) available. The exact original executable for the matches and timing was built from the clean commit before any edits. To rebuild it alongside the current engine, use a checkout with the original commit in its history.

```sh
mkdir -p build/original
git archive e44e62576fc4ad4f59dea18cf5827a0ac1835c25 src Makefile | tar -x -C build/original
make -C build/original
cp build/original/build/meridian build/base
make test replay
make arena
python3 bench/reproduce.py results/v4.txt results/v4-deep.txt
python3 bench/reproduce.py results/v4-clock.txt
python3 bench/review.py results/v4.txt --nodes 80000 --games 5
for e in base meridian meridian base base meridian meridian base; do
    python3 bench/speed.py build/$e
done
# Optional Node 22+ conversion test
node bench/conversion.mjs build/base build/base
node bench/conversion.mjs build/meridian build/base
```

The node reruns compare every move against the saved records. A clock rerun records a new result. To regenerate the evaluation, use the following commands. The teacher uses the revision-three compatibility build, runs three workers and assigns whole games to workers for deterministic history. Its 166,549 output rows contain a position key and White's search score.

```sh
make build/teacher build/distill
python3 tune/games.py > build/games
build/teacher < build/games > build/labels
build/distill build/labels < build/games > build/regenerated4.hpp
cmp src/distilled.hpp build/regenerated4.hpp
```
