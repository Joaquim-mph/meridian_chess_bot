import AppKit
import WebKit

let assets = Bundle.main.resourceURL!

@main
final class App: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    var window: NSWindow!
    var view: WKWebView!
    let bridge = Bridge()

    func applicationDidFinishLaunching(_ notification: Notification) {
        let page = try! String(contentsOf:assets.appendingPathComponent("index.html"),encoding:.utf8)
        let menu = NSMenu()
        func group(_ title: String, _ actions: [(String,Selector,String)]) {
            let item = menu.addItem(withTitle:title,action:nil,keyEquivalent:"")
            let sub = NSMenu(title:title)
            item.submenu = sub
            for (name,action,key) in actions { sub.addItem(withTitle:name,action:action,keyEquivalent:key) }
        }
        group("Meridian",[("Quit Meridian",#selector(NSApplication.terminate(_:)),"q")])
        group("Edit",[("Cut",#selector(NSText.cut(_:)),"x"),("Copy",#selector(NSText.copy(_:)),"c"),
                      ("Paste",#selector(NSText.paste(_:)),"v"),("Select All",#selector(NSText.selectAll(_:)),"a")])
        group("Window",[("Minimize",#selector(NSWindow.miniaturize(_:)),"m"),("Close",#selector(NSWindow.performClose(_:)),"w")])
        NSApp.mainMenu = menu
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        // The first move can come from an engine, outside a user gesture.
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name:"native")
        let screen = NSScreen.main?.visibleFrame.size ?? NSSize(width:1280,height:860)
        let rect = NSRect(x:0,y:0,width:min(1240,screen.width-40),height:min(880,screen.height-60))
        window = NSWindow(contentRect:rect, styleMask:[.titled,.closable,.miniaturizable,.resizable],
                          backing:.buffered, defer:false)
        window.title = "Meridian"
        window.appearance = NSAppearance(named:.darkAqua)
        window.contentMinSize = NSSize(width:440,height:560)
        window.center()
        view = WKWebView(frame:rect,configuration:config)
        view.navigationDelegate = self
        window.contentView = view
        view.loadHTMLString(page,baseURL:nil)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
    }

    func webView(_ webView: WKWebView, decidePolicyFor nav: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(["about","applewebdata"].contains(nav.request.url?.scheme ?? "about") ? .allow : .cancel)
    }
    func deliver(_ data:Message) {
        if let script = response(data) { view.evaluateJavaScript(script) }
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let data = message.body as? Message else { return }
        handle(data)
    }
    func handle(_ data: Message) {
        switch data["op"] as? String {
        case "open":
            let panel = NSOpenPanel()
            panel.beginSheetModal(for:window) { response in
                guard response == .OK, let file = panel.url else { return }
                if let string = try? String(contentsOf:file,encoding:.utf8) {
                    self.deliver(["import":string])
                } else { self.deliver(["error":"Could not read this file as UTF-8."]) }
            }
        case "save":
            let panel = NSSavePanel()
            panel.nameFieldStringValue = data["format"] as? String == "fen" ? "position.fen" : "game.pgn"
            panel.beginSheetModal(for:window) { response in
                guard response == .OK, let file = panel.url, let text = data["text"] as? String else { return }
                do { try text.write(to:file,atomically:true,encoding:.utf8) }
                catch { self.deliver(["error":"Could not save the file."]) }
            }
        case "copy":
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(data["text"] as? String ?? "",forType:.string)
        default:
            bridge.submit(data) { [weak self] script in self?.view.evaluateJavaScript(script) }
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        bridge.shutdown()
        webView.reload()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification:Notification) { bridge.shutdown() }

    static func main() {
        signal(SIGPIPE,SIG_IGN)
        let app = NSApplication.shared
        let delegate = App()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }
}
