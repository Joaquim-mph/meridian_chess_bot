// One instance per player per game. stdout belongs exclusively to the host.
using System;
using System.IO;
using System.Linq;
using ChessChallenge.API;
using ChessChallenge.Chess;
using Position = ChessChallenge.Chess.Board;
using ApiBoard = ChessChallenge.API.Board;

public static class DivertedConsole
{
    public static void Write(params object[] values) {}
}

internal static class BotWorker
{
    static int Main(string[] args)
    {
        var output = Console.Out;
        Console.SetOut(TextWriter.Null);
        try
        {
            var bots = typeof(BotWorker).Assembly.GetTypes().Where(t =>
                !t.IsAbstract && typeof(IChessBot).IsAssignableFrom(t) &&
                t.Namespace != null && t.Namespace.StartsWith("auto_Bot_") &&
                (t.Name == t.Namespace.Substring(5) || t.Name == "MyBot")).ToArray();
            if (args[0] == "--list")
            {
                foreach (var t in bots) output.WriteLine(t.Namespace.Substring(9));
                return 0;
            }
            var type = bots.Single(t => t.Namespace == "auto_Bot_" + int.Parse(args[0]));
            var player = (IChessBot)Activator.CreateInstance(type, true);
            output.WriteLine("ready");
            string line;
            while ((line = Console.ReadLine()) != null)
            {
                // Replay from the initial FEN to retain the actual repetition history.
                var fields = line.Split('|');
                var board = new Position();
                board.LoadPosition(fields[0]);
                foreach (string uci in fields[1].Split(' ', StringSplitOptions.RemoveEmptyEntries))
                {
                    var move = MoveUtility.GetMoveFromUCIName(uci, board);
                    board.MakeMove(move, false);
                }
                var view = new ApiBoard(board);
                var time = fields[2].Split(' ').Select(int.Parse).ToArray();
                var answer = player.Think(view, new Timer(time[0], time[1], time[2], time[3]));
                output.WriteLine("bestmove " + MoveUtility.GetMoveNameUCI(new ChessChallenge.Chess.Move(answer.RawValue)));
            }
            return 0;
        }
        catch (Exception error)
        {
            output.WriteLine("error " + error.GetBaseException().GetType().Name);
            return 1;
        }
    }
}
