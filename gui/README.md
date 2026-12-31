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
- The sliders above the move list pause play and let you change either player. After changing settings, press **Resume**. A pause stops current searches. Resuming starts fresh workers with the complete move history.
- **Import** reads one PGN main line or a six-field FEN from text or a UTF-8 file. Imports use the current player and clock settings and open paused unless the board is terminal. Annotations, variations and per-move clock data are discarded. **Export** copies or saves the whole PGN or the FEN at the displayed move.
- **Analysis** shows Meridian's score from White's perspective, search depth and principal variation in algebraic notation. It uses the playing engine's actual search on Meridian's turn. For other positions, including archived bot turns, a separate Meridian process searches for up to 2.2 seconds. The challenge API returns a move without standardized search statistics. Turn off analysis to hide the line and stop the extra process.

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

The GUI test runs the packaged page in a hidden, in-process WebKit view with the real Swift engine bridge. It exercises both input methods, history, clocks, promotions, castling, en passant, terminal positions, game import and export, live analysis, stale replies and real worker games. It writes `build/preview.png`. Native file panels and the visible WKWebView window require a normal desktop session.

With Node 22 or later, `node gui/archive.mjs` also checks PGN round trips against one game from each Swiss round and ten from each knockout stage. It compares the complete move sequence and final FEN for 134 games.

The optional probe starts each worker from the standard position with the specified clock and wall-time limit. It checks one opening move per bot and exits nonzero for any exception, timeout or illegal move. On this Mac, **624 of 627** returned legal moves in the 15-second probe. Bot 24 intentionally waits then returns a null move. Bot 190 throws on every call. Bot 621 waits about two minutes before returning a move. These novelty entries remain selectable. Other submissions may also fail in specific positions, including Bot 4 which exits when checked. To probe a subset, append IDs, for example `python3 gui/probe.py --seconds 15 614 514 498`.
