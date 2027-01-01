import Foundation
import Darwin
import JavaScriptCore

// The same serial queue as Player owns the context, files and worker slots.
// WebKit only receives summaries and explicitly requested game records.
final class TournamentHost {
    private var context: JSContext?
    private var director: JSValue?
    private var lock: Int32 = -1
    private var bundleID: NSNumber?
    private var players: [String:Player] = [:]
    private var send: ((String) -> Void)?
    var directory = FileManager.default.urls(for:.applicationSupportDirectory, in:.userDomainMask)[0]
        .appendingPathComponent("Meridian/Tournaments", isDirectory:true)

    func shutdown() {
        for p in players.values { p.stop() }
        players.removeAll()
        director = nil
        context = nil
        if lock >= 0 { close(lock); lock = -1 }
        send = nil
    }

    private func error(_ message: String) {
        if let script = response(["tournament":["error":message]]) { send?(script) }
    }

    // package.py replaces the whole bundle on rebuild. Don't silently launch
    // different binaries under the versions loaded by an already open window.
    private func resourceID() throws -> NSNumber? {
        try FileManager.default.attributesOfItem(atPath:assets.path)[.systemFileNumber] as? NSNumber
    }

    private func engine(_ data: Message) {
        guard let slot = data["slot"] as? String else { return }
        switch data["op"] as? String {
        case "prepare":
            guard let id = data["engine"] as? String else { return }
            do {
                guard try resourceID() == bundleID else { throw CocoaError(.fileReadUnknown) }
                let player = try Player(slot, id, tournament:true) { [weak self] reply in
                    self?.director?.invokeMethod("reply", withArguments:[reply])
                }
                players[slot] = player
                player.prepare(data)
            } catch {
                queue.async { [weak self] in
                    self?.director?.invokeMethod("reply", withArguments:[
                        ["slot":slot, "line":"Could not launch engine. Reopen Meridian if you rebuilt the app."]])
                }
            }
        case "stop":
            players.removeValue(forKey:slot)?.stop()
        case "go":
            players[slot]?.search(data, 1)
        default: break
        }
    }

    private func initialize() throws {
        let fm = FileManager.default
        try fm.createDirectory(at:directory, withIntermediateDirectories:true)
        // A second app instance must never recover or rate the same games.
        lock = open(directory.appendingPathComponent(".lock").path,
                    O_CREAT | O_RDWR | O_EXLOCK | O_NONBLOCK | O_CLOEXEC, 0o600)
        guard lock >= 0 else { throw POSIXError(POSIXErrorCode(rawValue:errno) ?? .EIO) }
        let ids = try fm.contentsOfDirectory(at:directory, includingPropertiesForKeys:nil)
            .filter { $0.pathExtension == "json" }
            .compactMap { Int($0.deletingPathExtension().lastPathComponent) }.sorted()
        bundleID = try resourceID()
        let script = try String(contentsOf:assets.appendingPathComponent("tournament.js"), encoding:.utf8)
        let js = JSContext()!
        js.exceptionHandler = { [weak self] ctx, exception in
            ctx?.exception = exception
            self?.error(exception?.toString() ?? "Tournament error")
        }
        let engine: @convention(block) (JSValue) -> Void = { [weak self] data in
            if let request = data.toDictionary() as? Message { self?.engine(request) }
        }
        let publish: @convention(block) (String) -> Void = { [weak self] json in
            self?.send?("window.receive({tournament:\(json)})")
        }
        let now: @convention(block) () -> Double = { ProcessInfo.processInfo.systemUptime * 1000 }
        let read: @convention(block) (Int) -> String = { [directory] id in
            (try? String(contentsOf:directory.appendingPathComponent("\(id).json"), encoding:.utf8)) ?? ""
        }
        let write: @convention(block) (Int, String) -> String = { [directory] id, json in
            do {
                try json.write(to:directory.appendingPathComponent("\(id).json"), atomically:true, encoding:.utf8)
                return ""
            } catch { return error.localizedDescription }
        }
        js.setObject(engine, forKeyedSubscript:"engine" as NSString)
        js.setObject(publish, forKeyedSubscript:"publish" as NSString)
        js.setObject(now, forKeyedSubscript:"now" as NSString)
        js.setObject(read, forKeyedSubscript:"read" as NSString)
        js.setObject(write, forKeyedSubscript:"write" as NSString)
        let info = ProcessInfo.processInfo
        let cores = info.activeProcessorCount
        let gib = Int(info.physicalMemory >> 30)
        let limit = max(1, min(16, cores, gib))
        let auto = max(1, min(limit, cores / 2, gib / 2))
        js.setObject(["cores":cores, "gib":gib, "limit":limit, "auto":auto],
                     forKeyedSubscript:"hardware" as NSString)
        let runner = js.evaluateScript(script + "\nnew Tournament({engine,publish,now,read,write}, engines, hardware)")
        guard js.exception == nil, let runner = runner else { throw CocoaError(.fileReadCorruptFile) }
        context = js
        director = runner
        runner.invokeMethod("restore", withArguments:[ids])
        if js.exception != nil { throw CocoaError(.fileReadCorruptFile) }
    }

    func handle(_ data: Message, deliver: @escaping (String) -> Void) {
        send = { script in DispatchQueue.main.async { deliver(script) } }
        if context == nil {
            do { try initialize() }
            catch {
                self.error("Could not open tournament history. \(error.localizedDescription)")
                shutdown()
                return
            }
        }
        if data["action"] as? String == "start", (try? resourceID()) != bundleID {
            error("Reopen Meridian to use the rebuilt engines.")
            return
        }
        director?.invokeMethod("command", withArguments:[data])
    }
}
