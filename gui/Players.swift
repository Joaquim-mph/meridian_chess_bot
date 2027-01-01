import Foundation
import Darwin

let queue = DispatchQueue(label: "meridian.engines", qos: .userInitiated)
typealias Message = [String: Any]

// All mutable worker state belongs to the serial engine queue. Each process
// has a private reader, so a bot that never returns cannot block other seats.
final class Player {
    let task = Process()
    let input = Pipe()
    let output = Pipe()
    let engine: String
    let slot: String
    let send: (Message) -> Void
    var request: Int?
    var stopped = false
    var configured = false
    var preparing = false
    var started: TimeInterval?
    var deadline: DispatchWorkItem?
    var stats = Message()

    init(_ slot: String, _ engine: String, tournament: Bool = false, send: @escaping (Message) -> Void) throws {
        self.slot = slot
        self.engine = engine
        self.send = send
        let folder = assets.appendingPathComponent("worker")
        if engine == "meridian" {
            task.executableURL = assets.appendingPathComponent("meridian")
        } else {
            guard let number = Int(engine), number >= 0 else { throw CocoaError(.fileReadInvalidFileName) }
            let launcher = folder.appendingPathComponent("dotnet.path")
            if let path = try? String(contentsOf: launcher, encoding: .utf8) {
                task.executableURL = URL(fileURLWithPath: path)
            } else {
                task.executableURL = folder.appendingPathComponent("host")
            }
            if tournament {
                var env = ProcessInfo.processInfo.environment
                env["DOTNET_PROCESSOR_COUNT"] = "1"
                task.environment = env
            }
            task.arguments = [folder.appendingPathComponent("Chess-Challenge.dll").path, String(number)]
        }
        task.standardInput = input
        task.standardOutput = output
        task.standardError = FileHandle.nullDevice
        task.currentDirectoryURL = FileManager.default.temporaryDirectory
        try task.run()
        DispatchQueue.global(qos: .userInitiated).async { [self] in
            let stream = output.fileHandleForReading
            var buffer = Data()
            while true {
                let bytes = stream.availableData
                if bytes.isEmpty { break }
                let received = ProcessInfo.processInfo.systemUptime
                buffer.append(bytes)
                while let end = buffer.firstIndex(of: 10) {
                    let line = String(decoding: buffer[..<end], as: UTF8.self)
                    buffer.removeSubrange(...end)
                    queue.async { self.receive(line, received) }
                }
                if buffer.count > 65536 { break }
            }
            queue.async { self.receive("error Engine stopped unexpectedly") }
        }
    }

    func stop() {
        deadline?.cancel()
        stopped = true
        request = nil
        if task.isRunning { kill(task.processIdentifier, SIGKILL) }
    }

    // Tournament clocks begin after both worker handshakes. Timestamp the
    // response on the pipe reader, before other games or disk I/O can delay it.
    func watch(_ ms: Int) {
        deadline?.cancel()
        started = ProcessInfo.processInfo.systemUptime
        let item = DispatchWorkItem { [weak self] in self?.receive("timeout") }
        deadline = item
        queue.asyncAfter(deadline:.now() + .milliseconds(ms), execute:item)
    }

    func prepare(_ data: Message) {
        request = 0
        preparing = true
        watch(20000)
        if engine == "meridian" {
            let hash = min(512,max(1,data["hash"] as? Int ?? 32))
            configured = true
            write("setoption name Hash value \(hash)\nsetoption name Threads value 1\nisready")
        }
    }

    func receive(_ line: String, _ received: TimeInterval = ProcessInfo.processInfo.systemUptime) {
        guard !stopped, let token = request else { return }
        if line.hasPrefix("info string invalid") { receive("error Invalid position"); return }
        if started != nil && line.hasPrefix("info ") {
            let fields = line.split(separator:" ")
            if fields.count > 2 && fields[1] == "depth" { stats["depth"] = Int(fields[2]) }
            if fields.count >= 5 && fields[1] == "nodes" {
                stats["nodes"] = Int(fields[2])
                stats["searchMs"] = Int(fields[4])
                if stats["depth"] == nil { stats["depth"] = 0 }
            }
            return
        }
        let ready = preparing && (line == "ready" || line == "readyok")
        var reply: Message = ["slot": slot, "id": token, "line": ready ? "ready" : line]
        if ready || line.hasPrefix("bestmove ") || line.hasPrefix("error ") || line == "timeout" {
            request = nil
            preparing = false
            deadline?.cancel()
            if let start = started {
                reply["elapsed"] = max(0, (received - start) * 1000)
                reply.merge(stats) { first, _ in first }
                stats.removeAll()
                started = nil
            }
            if line.hasPrefix("error ") || line == "timeout" { stop() }
        } else if !line.hasPrefix("info depth ") { return }
        send(reply)
    }

    func write(_ text: String) {
        do { try input.fileHandleForWriting.write(contentsOf: Data((text + "\n").utf8)) }
        catch { queue.async { self.receive("error Could not reach engine") } }
    }

    func search(_ data: Message, _ token: Int) {
        request = token
        func number(_ key: String, _ minValue: Int, _ maxValue: Int) -> Int {
            min(maxValue, max(minValue, data[key] as? Int ?? minValue))
        }
        let fen = data["fen"] as? String ?? ""
        let moves = data["moves"] as? String ?? ""
        guard fen.split(separator:" ").count == 6, fen.range(of: #"^[a-hKQkqBNRPbnrpw0-9/ -]{15,110}$"#, options: .regularExpression) != nil,
              moves.range(of: #"^([a-h][1-8][a-h][1-8][nbrq]? ?)*$"#, options: .regularExpression) != nil
        else { receive("error Invalid position"); return }
        let own = number("own",1,86400000), other = number("other",1,86400000)
        let inc = number("inc",0,600000), initial = number("initial",1,86400000)
        var text: String
        if engine == "meridian" {
            let ms = number("ms",0,600000), depth = number("depth",0,100)
            let white = fen.split(separator: " ")[1] == "w"
            let usWhite = moves.split(separator:" ").count % 2 == 0 ? white : !white
            let times = "wtime \(usWhite ? own : other) btime \(usWhite ? other : own) winc \(inc) binc \(inc)"
            let budget = ms > 0 ? "movetime \(ms)" : times
            text = ""
            if !configured {
                configured = true
                text = "setoption name Hash value \(number("hash",1,512))\n"
                text += "setoption name Threads value \(number("threads",1,16))\n"
            }
            text += "position fen \(fen) moves \(moves)\ngo \(budget)"
            if depth > 0 { text += " depth \(depth)" }
        } else {
            text = "\(fen)|\(moves)|\(own) \(other) \(initial) \(inc)"
        }
        if let timeout = data["timeout"] as? Int { watch(timeout) }
        write(text)
    }
}

final class Bridge {
    var players: [String: Player] = [:]
    let tournaments = TournamentHost()

    func handle(_ data: Message, send: @escaping (Message) -> Void) {
        guard let slot = data["slot"] as? String, ["w","b","analysis"].contains(slot) else { return }
        if data["op"] as? String == "stop" {
            players.removeValue(forKey: slot)?.stop()
            return
        }
        guard data["op"] as? String == "go", let engine = data["engine"] as? String, let token = data["id"] as? Int else { return }
        if let p = players[slot], p.request != nil || p.engine != engine || !p.task.isRunning || p.stopped {
            p.stop()
            players[slot] = nil
        }
        do {
            if players[slot] == nil { players[slot] = try Player(slot, engine, send: send) }
            players[slot]?.search(data, token)
        } catch { send(["slot":slot, "id":token, "line":"error Could not launch engine"]) }
    }
    func submit(_ data: Message, deliver: @escaping (String) -> Void) {
        queue.async {
            if data["op"] as? String == "tournament" {
                self.tournaments.handle(data, deliver:deliver)
                return
            }
            self.handle(data) { reply in
                guard let script = response(reply) else { return }
                DispatchQueue.main.async { deliver(script) }
            }
        }
    }

    func shutdown() {
        queue.sync {
            for player in players.values { player.stop() }
            players.removeAll()
            tournaments.shutdown()
        }
    }
}

func response(_ data:Message) -> String? {
    guard let bytes = try? JSONSerialization.data(withJSONObject:data) else { return nil }
    return "window.receive(\(String(decoding:bytes,as:UTF8.self)))"
}
