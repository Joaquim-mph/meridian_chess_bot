// Exercise the bundled page and real worker bridge even without an XPC
// connection to WebKit's renderer. Only this test uses the in-process WebView.
import AppKit
import WebKit
import JavaScriptCore

let assets = URL(fileURLWithPath:"build/Meridian.app/Contents/Resources")

@main
struct Smoke {
    static func main() throws {
        signal(SIGPIPE,SIG_IGN)
        _ = NSApplication.shared
        let rect = NSRect(x:0,y:0,width:1160,height:820)
        let window = NSWindow(contentRect:rect,styleMask:.borderless,backing:.buffered,defer:false)
        let view = WebView(frame:rect,frameName:nil,groupName:nil)!
        window.contentView = view
        let page = try String(contentsOf:assets.appendingPathComponent("index.html"),encoding:.utf8)
        view.mainFrame.loadHTMLString(page,baseURL:nil)
        let deadline = Date(timeIntervalSinceNow:5)
        while view.stringByEvaluatingJavaScript(from:"typeof window.receive") != "function" {
            if Date() > deadline { print("Page failed to initialize"); exit(1) }
            RunLoop.main.run(until:Date(timeIntervalSinceNow:0.05))
        }

        let bridge = Bridge()
        let callback: @convention(block) (JSValue) -> Void = { value in
            guard let data = value.toDictionary() as? Message else { return }
            switch data["op"] as? String {
            case "tested":
                print(data["result"] ?? "No result")
                bridge.shutdown()
                exit(data["ok"] as? Bool == true ? 0 : 1)
            case "preview":
                if let rep = view.bitmapImageRepForCachingDisplay(in:rect) {
                    view.cacheDisplay(in:rect,to:rep)
                    let png = rep.representation(using:.png,properties:[:])
                    try? png?.write(to:URL(fileURLWithPath:"build/preview.png"))
                }
            default:
                bridge.submit(data) { script in _ = view.stringByEvaluatingJavaScript(from:script) }
            }
        }
        let context:JSContext = view.mainFrame.javaScriptContext
        context.setObject(callback,forKeyedSubscript:"dispatchNative" as NSString)
        let test = try String(contentsOfFile:"gui/smoke.js",encoding:.utf8)
        _ = view.stringByEvaluatingJavaScript(from:"analyze()\n"+test)
        withExtendedLifetime(window) { RunLoop.main.run(until:Date(timeIntervalSinceNow:30)) }
        bridge.shutdown()
        print("GUI test timed out")
        exit(2)
    }
}
