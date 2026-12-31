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

    init(_ slot: String, _ engine: String, send: @escaping (Message) -> Void) throws {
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
                buffer.append(bytes)
                while let end = buffer.firstIndex(of: 10) {
                    let line = String(decoding: buffer[..<end], as: UTF8.self)
                    buffer.removeSubrange(...end)
                    queue.async { self.receive(line) }
                }
                if buffer.count > 65536 { break }
            }
            queue.async { self.receive("error Engine stopped unexpectedly") }
        }
    }

    func stop() {
        stopped = true
        request = nil
        if task.isRunning { kill(task.processIdentifier, SIGKILL) }
    }

    func receive(_ line: String) {
        guard !stopped, let token = request else { return }
        if line.hasPrefix("info string invalid") { receive("error Invalid position"); return }
        if line.hasPrefix("bestmove ") || line.hasPrefix("error ") {
            request = nil
            if line.hasPrefix("error ") { stop() }
        } else if !line.hasPrefix("info depth ") { return }
        send(["slot": slot, "id": token, "line": line])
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
        do { try input.fileHandleForWriting.write(contentsOf: Data((text + "\n").utf8)) }
        catch { receive("error Could not reach engine") }
    }
}

final class Bridge {
    var players: [String: Player] = [:]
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
        }
    }
}

func response(_ data:Message) -> String? {
    guard let bytes = try? JSONSerialization.data(withJSONObject:data) else { return nil }
    return "window.receive(\(String(decoding:bytes,as:UTF8.self)))"
}
