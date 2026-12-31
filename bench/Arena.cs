// The challenge is the independent referee. Neither engine adjudicates games.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using ChessChallenge.Chess;
using API = ChessChallenge.API;

public static class Budget
{
    public class Stop : Exception { }
    public static API.Move Best;
    public static long Limit, Nodes;
    public static void Visit()
    {
        if (Nodes == Limit) throw new Stop();
        ++Nodes;
    }
}

interface IPlayer : IDisposable
{
    void NewGame();
    string Pick(Board b, List<string> moves, int nodes, int[] clocks, int initial, int inc);
}

sealed class Submission : IPlayer
{
    readonly int id;
    API.IChessBot bot;
    public Submission(int id) { this.id = id; }
    public void NewGame()
    {
        bot = id switch {
            614 => new Bot_614(), 514 => new Bot_514(), 498 => new Bot_498(),
            _ => throw new ArgumentException("unknown bot")
        };
    }
    public string Pick(Board b, List<string> moves, int nodes, int[] clocks, int initial, int inc)
    {
        int side = b.IsWhiteToMove ? 0 : 1;
        var view = new API.Board(b);
        Budget.Limit = nodes > 0 ? nodes : long.MaxValue;
        Budget.Nodes = 0;
        Budget.Best = default;
        var timer = nodes > 0 ? new API.Timer(1000000000)
            : new API.Timer(clocks[side], clocks[1-side], initial, inc);
        API.Move answer;
        try { answer = bot.Think(view, timer); }
        catch (Budget.Stop) { answer = Budget.Best; }
        return MoveUtility.GetMoveNameUCI(new Move(answer.RawValue));
    }
    public void Dispose() {}
}

sealed class Uci : IPlayer
{
    readonly Process proc;
    string Until(string prefix)
    {
        while (true)
        {
            var line = proc.StandardOutput.ReadLine();
            if (line == null) throw new IOException("UCI engine exited");
            if (line.StartsWith(prefix, StringComparison.Ordinal)) return line;
        }
    }
    void Send(string text) => proc.StandardInput.WriteLine(text);
    public Uci(string path)
    {
        proc = Process.Start(new ProcessStartInfo(Path.GetFullPath(path)) {
            UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardInput = true
        });
        proc.StandardInput.AutoFlush = true;
        Send("uci");
        Until("uciok");
    }
    public void NewGame()
    {
        Send("ucinewgame");
        Send("isready");
        Until("readyok");
    }
    public string Pick(Board b, List<string> moves, int nodes, int[] clocks, int initial, int inc)
    {
        Send("position startpos moves " + string.Join(" ", moves));
        Send(nodes > 0 ? $"go nodes {nodes}" :
             $"go wtime {clocks[0]} btime {clocks[1]} winc {inc} binc {inc}");
        return Until("bestmove ").Split(' ')[1];
    }
    public void Dispose()
    {
        if (!proc.HasExited) Send("quit");
        if (!proc.WaitForExit(2000)) proc.Kill();
        proc.Dispose();
    }
}

class Arena
{
    static IPlayer Player(string arg) =>
        int.TryParse(arg, out int id) ? new Submission(id) : new Uci(arg);

    static void Apply(Board b, List<string> moves, string text)
    {
        var legal = new MoveGenerator().GenerateMoves(b);
        foreach (var m in legal)
            if (MoveUtility.GetMoveNameUCI(m) == text)
            {
                b.MakeMove(m, false);
                moves.Add(text);
                return;
            }
        throw new InvalidDataException("illegal " + text + " after " + string.Join(" ",moves));
    }

    // stdin: one opening per line, zero-based index followed by UCI moves
    static void Main(string[] args)
    {
        using var a = Player(args[0]);
        using var b = Player(args[1]);
        int nodes = int.Parse(args[2]), initial = int.Parse(args[3]), inc = int.Parse(args[4]);
        if (nodes <= 0 && initial <= 0) throw new ArgumentException("missing budget");
#if CLOCK
        if (nodes != 0) throw new ArgumentException("use clock control with this build");
        // Exercise the JIT outside both clocks, then discard the warm-up game.
        var warm = new Board();
        warm.LoadStartPosition();
        foreach (IPlayer player in new[] { a, b })
        {
            player.NewGame();
            player.Pick(warm, new List<string>(), 0, new[] { 1500, 1500 }, 1500, 0);
        }
#else
        if (nodes <= 0) throw new ArgumentException("use the CLOCK build for time controls");
#endif
        string line;
        while ((line = Console.ReadLine()) != null)
        {
            string[] opening = line.Split(' ');
            for (int swap = 0; swap < 2; ++swap)
            {
                a.NewGame();
                b.NewGame();
                var board = new Board();
                board.LoadStartPosition();
                var moves = new List<string>();
                foreach (string text in opening.Skip(1)) Apply(board, moves, text);
                int[] clocks = {initial, initial};
                GameResult state;
                while ((state = Arbiter.GetGameState(board)) == GameResult.InProgress)
                {
                    if (moves.Count >= 400) { state = GameResult.DrawByArbiter; break; }
                    int side = board.IsWhiteToMove ? 0 : 1;
                    var player = side == swap ? a : b;
                    var sw = Stopwatch.StartNew();
                    string text = player.Pick(board,moves,nodes,clocks,initial,inc);
                    if (nodes == 0)
                    {
                        clocks[side] -= (int)Math.Ceiling(sw.Elapsed.TotalMilliseconds);
                        if (clocks[side] <= 0)
                        {
                            state = side == 0 ? GameResult.WhiteTimeout : GameResult.BlackTimeout;
                            break;
                        }
                        clocks[side] += inc;
                    }
                    Apply(board, moves, text);
                }
                string result = Arbiter.IsDrawResult(state) ? "D" :
                    (Arbiter.IsWhiteWinsResult(state) == (swap == 0) ? "W" : "L");
                Console.WriteLine($"{opening[0]} {swap} {result} {state} {string.Join(" ",moves)}");
            }
        }
    }
}
