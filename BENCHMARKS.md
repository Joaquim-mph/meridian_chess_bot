# Meridian benchmark report for revision three

For the current engine, see the [revision four optimization report](OPTIMIZATION.md). The games and source observations below describe the previous engine.

Meridian scored **89.8%** in 240 games against the three highest-rated entries in [RatingsList.txt](https://github.com/SebLague/Tiny-Chess-Bot-Challenge-Results/blob/main/RatingsList.txt). This is the percentage of possible match points, with half a point for a draw. Each side had a budget of 16,000 search calls per move. Scores are specific to these openings, opponents and budgets. The archive's rating scale cannot be extrapolated to Meridian from this experiment.

| Opponent | Archive rank | Wins | Draws | Losses | Score | Paired standard error |
|---|---:|---:|---:|---:|---:|---:|
| [Boychesser](results/bot-614.txt) | 1 | 66 | 6 | 8 | 86.25% | 4.2 pp |
| [smol.cs](results/bot-514.txt) | 2 | 64 | 12 | 4 | 87.50% | 2.7 pp |
| [Kinglet](results/bot-498.txt) | 3 | 75 | 3 | 2 | 95.63% | 2.0 pp |
| All three | | 205 | 21 | 14 | 89.79% | 2.2 pp |

Scores and colors in all tables are from Meridian's perspective. The aggregate standard error uses the mean of all six games per opening as one observation. The openings are a fixed slice of a single curated collection, so this measures variation within the sample. The sample excludes unfamiliar opponents and longer tournament controls.

### Clock check

A second match used 2.5 seconds per side plus 25 ms per move, openings 424–431, and the submissions' own time managers. No games ended on time. The combined score was **85.42%** with an opening-level standard error of 5.16 percentage points. Eight openings give a much less precise estimate than the main experiment.

| Opponent | Wins | Draws | Losses | Score |
|---|---:|---:|---:|---:|
| [Boychesser](results/clock-614.txt) | 14 | 0 | 2 | 87.50% |
| [smol.cs](results/clock-514.txt) | 13 | 2 | 1 | 87.50% |
| [Kinglet](results/clock-498.txt) | 13 | 0 | 3 | 81.25% |
| All three | 40 | 2 | 6 | 85.42% |

The first smol.cs clock batch was interrupted by a runner rebuild. It was discarded in full and rerun on the same openings. Local builds now stage the output before replacing the assembly.

### Longer search

On [12 additional openings](results/deep-614.txt), indices 432–443, Meridian scored **19 wins, 2 draws and 3 losses** against Boychesser at 100,000 nodes per move. That is 83.3% with a paired standard error of 6.4 percentage points. Both the positions and the budget changed, so this small match cannot show a trend with search depth.

## Controls

- Every bot faced the same 40 [opening lines](https://github.com/SebLague/Tiny-Chess-Bot-Challenge-Results/blob/main/Knockout/Openings.json), zero-based indices 384–423. Each line has ten forced plies. Both sides played each color once, without pondering or book moves thereafter.
- The C# runner uses the [official challenge framework](https://github.com/SebLague/Chess-Challenge/tree/859910f51f13c532865e9bf545020db143665dc7) to generate and validate every move and determine the result. Illegal moves abort the batch. A game still in progress at ply 400 is drawn. No score adjudication or resignations are used.
- One search thread per side. Each C# player is freshly constructed per game and Meridian receives `ucinewgame`. Tables and move histories persist within each game. Meridian uses its default 32 MiB hash. Each opponent keeps its own original table size. Node matches can run several independent games concurrently.
- For the node test, [prepare.py](bench/prepare.py) instruments temporary copies of the submissions. Entry into the recursive search counts once, including root, quiescence and table hits. A large virtual starting time disables normal clock stops. A dedicated exception ends the search at the cap. Boychesser retains its last completed iteration. For the other two, the wrapper records each assignment to their root move. All move selection and evaluation logic comes from the repository code. Meridian counts entries by the same rule and can finish early on proven mate. Equal nodes isolate search decisions, though work per node differs.
- Clock games compile the original search code without counters or budget exceptions. Only the file-scoped namespace is removed for compiler compatibility. After a discarded warm-up, both sides get equal time. The referee charges elapsed time including the UCI round trip or API board construction, rounded up to milliseconds. Flag fall is checked before crediting the increment. Clock games run serially and are sensitive to machine load and scheduling.
- Recorded on Apple Silicon (arm64), macOS, Apple Clang 17, C++20 with `-O3 -DNDEBUG`, CoreCLR 10.0.0 and optimized Roslyn 3.9. The local C# 9 build uses the implicit zero constructor for API.Move. The official sources remain separate from the engine.

## Why these designs

[Boychesser](https://github.com/SebLague/Tiny-Chess-Bot-Challenge-Results/blob/main/Bots/Bot_614.cs) combines compact tapered tables with mobility, pawn placement relative to its king and an estimate of king exposure. Its history scores influence both ordering and reduction. Its use of cached search bounds as evaluations and limited room for pawn-race terms motivated separate static and searched scores and explicit passer features.

[smol.cs](https://github.com/SebLague/Tiny-Chess-Bot-Challenge-Results/blob/main/Bots/Bot_514.cs) uses learned rank and file terms, mobility around the king, adaptive aspiration windows and a null-move guard for pawn endings. Factoring placement by rank and file saves many parameters but misses interactions between the two. Meridian uses square tables and shares parameters across mirrored files.

[Kinglet](https://github.com/SebLague/Tiny-Chess-Bot-Challenge-Results/blob/main/Bots/Bot_498.cs) fits full piece-square tables and an efficient selective search into the challenge budget. The evaluation does little to distinguish static placement from active lines. Meridian also evaluates safe mobility, attacks by cheaper pieces, king pressure and loose targets. These are source-level observations. The experiments measure whole engines and groups of changes, so they cannot identify the strength contribution of an individual term.

## Development matches

Each row used paired colors. These development openings were available during tuning and are excluded from the final comparisons.

| Candidate vs control | Opening IDs | Nodes per move | W–D–L | Score |
|---|---|---:|---:|---:|
| [Fitted evaluation vs hand-set](results/fit.txt) | 64–111 | 5,000 | 37–15–44 | 46.4% |
| [Fitted first version vs Boychesser](results/v1.txt) | 128–159 | 8,000 | 44–8–12 | 75.0% |
| [Blend vs hand-set](results/blend-priors.txt) | 0–63 | 6,500 | 65–24–39 | 60.2% |
| [Blend vs fitted](results/blend-v1.txt) | 0–63 | 6,500 | 59–28–41 | 57.0% |
| [Second search vs blend](results/v2.txt) | 160–223 | 8,000 | 56–37–35 | 58.2% |
| [Third search vs second](results/v3.txt) | 224–295 | 9,000 | 61–50–33 | 59.7% |

**Evaluation.** The optimizer read 11,280 knockout games. It partitions games by the position after ten plies. Transpositions take the highest matching opening ID. IDs 0–351 train, 352–383 validate and 384–511 are held out. Later positions can still transpose across games. There is no opening lookup in the engine.

The [training log](results/training.log) covers 832,744 training and 16,329 validation positions. Sampling starts after 14 plies, requires a quiet next move without check on either side and excludes long sequences without captures or pawn moves. The optimizer uses Adam with a fixed seed and logistic loss on game result, with draws worth 0.5. It retains the lowest validation loss across 32 epochs. Loss improved from 0.54352 to 0.51935, but the fully fitted version failed to establish an advantage in play. For example, the learned middlegame rook and bishop base values were only 49 points apart. The blend uses one eighth of the fit for material, five eighths for square tables and three eighths for the other terms. These fractions were design choices tested together.

**Search.** Reanalysis of the first losses found missed captures and large swings even in roughly level positions. Revision two added singular and principal-variation recapture extensions, retained checking sacrifices on the principal variation in quiescence, and carried forward a new fully searched root move if a later sibling timed out. It also added the pawn ending table and pressure against a lone king. Caching pawn and king terms raised throughput from about 1.41 to 1.54 million nodes/s in a local A/B run with identical moves and mean depth.

Revision three orders quiet moves by danger from cheaper attackers, ages the main quiet history, remembers quiescence stand-pat cutoffs and uses more selective late reductions, razoring and null-move pruning. The final single-thread build searched around 1.65 million nodes/s at an average completed depth of 10.42 in the 12-position speed test. These timings vary across runs. Optional helpers were added after the matches. The reported games use the single-thread algorithm.

## Remaining weaknesses

[Loss review](results/losses.log) records the largest estimated swing in each loss against Boychesser at 16,000 nodes. Each candidate continuation was searched from a cold start at 80,000 nodes, stopping the review once the evaluation had fallen below −450. Two examples were rechecked at one million nodes per position.

| Opening, side, ply | Played | Alternative | Evaluation after played move | After alternative |
|---|---|---|---:|---:|
| 390, Black, 48 | a8a2 | b8b7 | −575 | −160 |
| 407, White, 75 | c1a2 | b4b5 | −374 | −9 |

In the first position the rook went after a pawn and White could take the knight on c6. In the second, moving the knight let Black's rook invade on d3. Pushing the b-pawn immediately created a race. The figures are Meridian's own centipawn estimates from its side, with separate searches after each move. An independent analysis could find stronger continuations for either player. To inspect one, use the corresponding [game](results/bot-614.txt), pass all UCI moves preceding the listed ply to `position startpos moves`, then use `go nodes 1000000`.

Short searches can miss delayed threats after a material grab or undervalue a pawn race. The exchange test approximates pins, the selective search can discard sound sacrifices, and only the lone pawn ending has an exact solver. The test openings were kept out of tuning and these examples were analyzed after freezing the playing choices.

## Reproduce

Run from `Meridian/` with the [original archive](README.md#optional-tournament-archive) in its parent. The engine and saved-game replay work offline. Building the referee requires the .NET 8 SDK and the pinned challenge source. The preparation script downloads that source on first use into `build/challenge`. A populated cache works offline. No tournament submission is edited.

```sh
make build/v3
make test
make replay
make arena
python3 bench/reproduce.py
```

On this machine all 240 primary match games reproduced move for move. The separate replay test validated the moves and terminations of 1,000 saved games, including the development matches. The replay target also checks subsequent match logs.

The default reproduction uses `build/v3` and reruns all 240 fixed-node games into `build/reproduced/` and compares every move and result. Each original log begins with a JSON header giving the exact settings. `build/final` was the frozen single-thread executable, now reproduced by `build/v3`. Subsequent fields are opening ID, Meridian color (0 White or 1 Black), W/D/L, termination and all UCI moves. To repeat other experiments or run one new match, use the corresponding command below.

```sh
make variants
python3 bench/reproduce.py results/fit.txt results/v1.txt results/blend-*.txt results/v2.txt results/v3.txt
python3 bench/reproduce.py results/deep-614.txt
python3 bench/reproduce.py results/clock-*.txt
python3 bench/match.py 614 --start 448 --pairs 16 --nodes 25000 --jobs 2 --out build/new.txt
python3 bench/review.py results/bot-614.txt --nodes 80000 --games 8
python3 bench/speed.py
```

The development builds use the historical search and evaluation choices with the current board, cache and UCI driver. `build/cache` and `build/v2` now have the same cache. Toolchain differences, especially the .NET sorting implementation for tied moves, may affect exact reproduction. A clock rerun records fresh results.

On a Mac with a local CoreCLR runtime and Roslyn compiler but no SDK, `make arena-local` builds the same two configurations using the included small host. Set `NET` to the directory containing `libcoreclr.dylib` and runtime DLLs and `ROSLYN` to the directory containing `csc.exe`. This is the path used for the recorded results. On macOS, `make arena` selects it automatically when `dotnet` is missing, and reuses these paths from the ignored build directory after the first build. The runner prefers the SDK build when both exist.

To regenerate the weights, run the following. The training data comes from the existing archive and is never needed to play.

```sh
make build/tune
python3 tune/games.py > build/games
build/tune < build/games > build/regenerated.hpp
cmp src/weights.hpp build/regenerated.hpp
```
