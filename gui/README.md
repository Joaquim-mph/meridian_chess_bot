# Meridian desktop

Follow the [archive setup](../README.md#optional-tournament-archive) first. Open `build/Meridian.app` on the Mac where it was built. To build and open it from the repository root, run the following commands.

```sh
make play
```

`make gui` builds the app without opening it. The target is macOS 13 or newer with Xcode Command Line Tools, Python 3.9+ and the .NET 8 SDK. The first build downloads the [Chess Challenge API at the benchmark revision](https://github.com/SebLague/Chess-Challenge/tree/859910f51f13c532865e9bf545020db143665dc7) into `build/challenge`. Later builds reuse that cache. Machines with a local CoreCLR and C# 9 Roslyn compiler can use the same `NET` and `ROSLYN` directory settings as [the benchmark](../BENCHMARKS.md) if `dotnet` is unavailable. The app uses a local .NET runtime path. Rebuild it after moving to a different Mac or relocating .NET.

![A game against Meridian with legal destinations, move history, clocks and live analysis](preview.png)

## Play

- Choose White and Black separately. Each picker offers Human, Meridian and all 627 submissions in Swiss order. Search by name, author or bot number. The swap button exchanges both players and their settings. A lone human starts at the bottom unless you flip manually.
- Choose a time in minutes plus an increment in seconds. In **Custom**, use 1 minute and 0.1 seconds to match the archived tournament clock, or zero minutes for untimed play. Use **Start game** or move the first human piece. Click source and destination or drag a piece. A promotion opens a piece chooser.
- The sliders beside an engine open its settings. Set Meridian's move time to zero to use its own clock management, or specify milliseconds per move. Depth, threads and hash size are independent per seat. Challenge bots choose their own search limits. Their **Reported clock** changes the remaining time handed to the bot. The real clock runs at normal speed. In untimed games a bot sees a fresh 30 seconds per turn and a 60-second watchdog pauses a stuck bot.
- Click any move or use **←**, **→**, **Home** and **End** to pause and review. **Play from here** asks before replacing later moves and restores the clocks at the selected position. **F** flips the board. **Restart** retains the players and starting position. **New game** returns to the standard starting position and setup.
- Moves, captures, castling, check and checkmate have distinct sounds during play, history review and tournament replays. Use the **Move sounds** speaker button beside **Flip board** to mute them for the session. Background tournaments stay silent.
- The sliders above the move list pause play and let you change either player. After changing settings, press **Resume**. A pause stops current searches. Resuming starts fresh workers with the complete move history.
- **Import** reads one PGN main line or a six-field FEN from text or a UTF-8 file. Imports use the current player and clock settings and open paused unless the board is terminal. Annotations, variations and per-move clock data are discarded. **Export** copies or saves the whole PGN or the FEN at the displayed move.
- **Analysis** shows Meridian's score from White's perspective, search depth and principal variation in algebraic notation. It uses the playing engine's actual search on Meridian's turn. For other positions, including archived bot turns, a separate Meridian process searches for up to 2.2 seconds. The challenge API returns a move without standardized search statistics. Turn off analysis to hide the line and stop the extra process.

## Tournament Mode

Select **Tournament → Start tournament** to run Meridian against the top nine archived engines. The first nine in the Swiss list are also the top nine in the archive's ratings list. Each pair plays from the standard starting position with both colors, giving 18 rounds and 90 games. The default clock is 60 seconds per side plus 0.1 seconds per move. Both tournament clock fields use **seconds**.

- **Tournaments** accepts 2–32 distinct engines. Use the sliders beside each name to set Meridian's hash, depth or move time, or adjust the clock a challenge bot sees. Zero move time and depth let Meridian manage its clock. The real clock is identical for both sides. Standings use 1 point for a win, ½ for a draw and 0 for a loss, with wins breaking points ties. **Matrix** shows results against each numbered opponent as White, then Black.
- **Rankings** combines all rated games by engine ID. Select a row to see the engine's rating after each game and compare its place, record, score and Elo change across versions. New engines start at 1500. The default K-factor is 32. The rating pool is local to this installation and includes all clock settings.
- **Games** searches names, versions and termination reasons. Filter by tournament, engine and result. Select a game to use the board, move list, arrow keys, **Play moves**, **F** and **Export**. **Back** returns to the archive. Replay cannot change the recorded result or your regular board game.

To benchmark a new revision, finish the current tournament, quit Meridian and run `make play` after the changes. Choose the previous tournament and press **Repeat**. This uses the same configuration and current engines. Under **Settings**, **Edit a copy** lets you change the next run. Versions are short SHA-256 fingerprints of the packaged Meridian executable and each adapted bot source. The ratings carry forward across builds. Keep the same field, clock, settings and hardware for the most comparable results.

### Execution and recovery

The native host runs the same chess rules in a background JavaScriptCore context. Each game has fresh engine processes, no analysis or display delays, and a clock that starts after both workers are ready. Meridian uses one search thread. Challenge workers see one logical processor. Automatic parallelism budgets two logical cores and 2 GiB of physical memory per game, with at least one game. The scheduler can overlap rounds but never runs an engine in two games at once. macOS controls CPU placement and memory use.

**Pause** stops searches and retains positions and clocks at the last completed move in memory. **Resume** starts fresh workers. Reopening the app automatically continues a running tournament and leaves a paused one paused. Only unfinished games restart from the beginning after relaunch. Recovery pauses if a participant's build changed. Restore the earlier build or **Cancel** and **Repeat** with the new versions. Cancellation keeps finished results and ratings. Worker launch failures pause the event. After startup, timeouts, engine errors and illegal moves end the affected game. The replay limit of 1,600 plies is also the tournament draw limit.

The app saves one numbered JSON file per tournament in `~/Library/Application Support/Meridian/Tournaments/`. Back up this folder to keep the entire history. Each completion atomically updates the active file, including the schedule, parameters, standings, matrix, per-game Elo, PGN, clocks, termination and statistics. Meridian also reports nodes, search time and depth. Parallel finishes are scored immediately by replaying the completed results in schedule order from the initial ratings. Provisional Elo can change as earlier games arrive. Wall-clock games can still produce different moves between runs.

## Implementation and checks

[En Croissant](https://encroissant.org/) informed the board-first layout, player rows, side panel and evaluation bar. The pieces and controls are original SVGs. The local page uses [chess.js 0.13.4](https://github.com/jhlywa/chess.js/tree/v0.13.4) for move legality, notation and position handling. Its BSD license is preserved in [the vendored source](vendor/chess.js). The app includes the Chess Challenge MIT license.

The Swift host uses AppKit and WKWebView. No local server is required. Each engine seat owns a child process, even for two instances of the same bot. A background queue handles requests and separate readers consume the output pipes. The page accepts only legal replies with a current request ID and position. A failed bot pauses play so you can switch players. Process isolation contains exits and hangs, but these programs still run with the local user's permissions. Use trusted bot sources.

The GUI compiler stages copies in `build/players`. In addition to compiler compatibility edits, it applies the following repairs to otherwise unplayable submissions. They are identified in the picker. The original archive and competition results are unchanged.

| ID | Desktop adaptation |
| --- | --- |
| 143 | Use the existing eight-entry arrays on machines with narrower SIMD vectors. |
| 321 | Mask transposition indices to the allocated table size. |
| 366 | Restore the search invocation commented out with a logging statement. |
| 437 | Stop the depth-30 search on a clock budget and return its own root choice. |
| 611 | Keep a move when every score ties at the lower search bound. |

Run the following from `Meridian`.

```sh
make test
make gui-test
python3 gui/probe.py --seconds 15
```

The GUI test runs the packaged page in a hidden, in-process WebKit view with the real Swift engine bridge. It exercises both input methods, history, clocks, promotions, castling, en passant, terminal positions, game import and export, live analysis, stale replies, real worker games and a four-engine tournament. It writes `build/preview.png` and tournament previews. Native file panels and the visible WKWebView window require a normal desktop session.

With Node 22+, `make tournament-test` checks scheduling, Elo, failure and recovery behavior, then runs the ten-engine field through the GUI at 3 seconds plus 0.05 seconds per move. It exercises pause, host restart, replay, export, repeat and cancellation. Test archives go under `build/test-<UUID>/` so validation leaves your ratings untouched. Run `node gui/tournament-test.mjs /path/to/1.json` to audit a completed event's PGNs, pairings, matrix and Elo changes.

With Node 22 or later, `node gui/archive.mjs` also checks PGN round trips against one game from each Swiss round and ten from each knockout stage. It compares the complete move sequence and final FEN for 134 games.

The optional probe starts each worker from the standard position with the specified clock and wall-time limit. It checks one opening move per bot and exits nonzero for any exception, timeout or illegal move. On this Mac, **624 of 627** returned legal moves in the 15-second probe. Bot 24 intentionally waits then returns a null move. Bot 190 throws on every call. Bot 621 waits about two minutes before returning a move. These novelty entries remain selectable. Other submissions may also fail in specific positions, including Bot 4 which exits when checked. To probe a subset, append IDs, for example `python3 gui/probe.py --seconds 15 614 514 498`.
