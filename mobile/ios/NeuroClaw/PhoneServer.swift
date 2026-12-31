import Foundation
import Network
import UIKit
import WebKit

/// NeuroClaw's own server, running on the iPhone: the computer's server, not a copy of it. The iOS twin of
/// PhoneServer.kt.
///
/// `PhoneFiles/neuroclaw-server.js` is the computer's engine and web server bundled for phones (mobile/server, built
/// by scripts/release/build-mobile-server.mjs, put in the app by scripts/release/stage-ios.mjs). It runs in a hidden
/// WKWebView, because only web views get the fast JavaScript compiler on iOS. That code has no Node to call, so
/// everything it needs from the phone comes through one door, `NativeHost.call` (mobile/server/src/shims/host.ts):
/// files in this app's private storage, a log line, and the answers it gives to requests. The door must answer
/// before the JavaScript goes on, and the one synchronous call a WKWebView offers is `prompt()`; that is what carries it.
///
/// The app's pages are read from http://127.0.0.1:<port>. The listener is bound to the loopback address only, so
/// nothing on the network can reach it, and every request must carry this install's secret, a cookie that only
/// `openURL` sets.
@MainActor
final class PhoneServer: NSObject, ObservableObject {
    static let shared = PhoneServer()

    enum State: Equatable { case starting, ready, failed(String) }

    @Published private(set) var state: State = .starting
    @Published private(set) var port: UInt16 = 0

    private var engine: WKWebView?
    private var engineUp = false
    private var listener: NWListener?
    private var connections: [Int: NWConnection] = [:]
    private var nextId = 1
    private var restarts = 0
    private let queue = DispatchQueue(label: "ai.neuroclaw.phone-server")
    private let files = PhoneFiles()
    private let defaults = UserDefaults.standard

    /// Made once from the system's secure random source.
    private lazy var token: String = {
        if let kept = defaults.string(forKey: "phoneToken"), !kept.isEmpty { return kept }
        let made = Self.randomHex(24)
        defaults.set(made, forKey: "phoneToken")
        return made
    }()

    nonisolated static func randomHex(_ count: Int) -> String {
        var bytes = [UInt8](repeating: 0, count: count)
        let status = SecRandomCopyBytes(kSecRandomDefault, count, &bytes)
        precondition(status == errSecSuccess, "no secure random numbers")
        return bytes.map { String(format: "%02x", $0) }.joined()
    }

    var base: String { "http://127.0.0.1:\(port)" }

    /// The address that opens `path`: it sets the secret cookie, then goes to the page.
    func openURL(_ path: String) -> URL? {
        let safe = path.hasPrefix("/") && !path.hasPrefix("//") ? path : "/"
        var parts = URLComponents(string: "\(base)/__nc_open")
        parts?.queryItems = [URLQueryItem(name: "t", value: token), URLQueryItem(name: "to", value: safe)]
        return parts?.url
    }

    /// Start the engine and the local address. Safe to call more than once; called again each time the app comes back.
    func start() {
        if engine == nil { startEngine() } else { attachEngine() }
        if listener == nil { listen(on: UInt16(clamping: defaults.integer(forKey: "phoneServerPort"))) }
    }

    /// iOS may take a sleeping app's sockets away. Ask the address whether it still answers; if not, open it again on the same port.
    func checkListener() {
        guard listener != nil, port != 0, let nwPort = NWEndpoint.Port(rawValue: port) else { return }
        let probe = NWConnection(host: .ipv4(.loopback), port: nwPort, using: .tcp)
        var settled = false
        let settle: (Bool) -> Void = { [weak self] alive in
            DispatchQueue.main.async {
                guard !settled else { return }
                settled = true
                probe.cancel()
                if !alive { self?.reopen() }
            }
        }
        probe.stateUpdateHandler = { state in
            switch state {
            case .ready: settle(true)
            case .failed, .waiting: settle(false)
            default: break
            }
        }
        probe.start(queue: queue)
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { settle(false) }
    }

    private func reopen() {
        let old = port
        listener?.stateUpdateHandler = nil
        listener?.cancel()
        listener = nil
        listen(on: old)
    }

    /// Try again after a failure the person was shown.
    func retry() {
        restarts = 0
        restartEngine()
        start()
    }

    // MARK: - The engine

    private static let bridge = """
    (function () {
      window.NEUROCLAW_PLATFORM = 'ios';
      var ask = window.prompt.bind(window);
      window.NativeHost = { call: function (op, args) {
        var answer = ask(op, args);
        return answer === null ? '{"ok":false,"code":"EIO","message":"the app did not answer"}' : answer;
      } };
      // The engine page is a file, so the web's cross-site rules would stop it reading other sites (the Store, the wiki,
      // search). Its requests are made by the app instead.
      var toBase64 = function (bytes) {
        var s = '';
        for (var i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
        return btoa(s);
      };
      window.fetch = async function (input, init) {
        var request = new Request(input, init);
        if (request.signal.aborted) throw request.signal.reason || new DOMException('Aborted', 'AbortError');
        var headers = {};
        request.headers.forEach(function (v, k) { headers[k] = v; });
        var body = request.method === 'GET' || request.method === 'HEAD' ? '' : toBase64(new Uint8Array(await request.arrayBuffer()));
        var stopped = new Promise(function (_, reject) {
          request.signal.addEventListener('abort', function () { reject(request.signal.reason || new DOMException('Aborted', 'AbortError')); });
        });
        var answer = await Promise.race([stopped, window.webkit.messageHandlers.ncFetch.postMessage(
          { url: request.url, method: request.method, headers: headers, body: body, redirect: request.redirect })]);
        var raw = atob(answer.body), bytes = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        var empty = answer.status === 204 || answer.status === 205 || answer.status === 304;
        var response = new Response(empty ? null : bytes, { status: answer.status, headers: answer.headers });
        Object.defineProperty(response, 'url', { value: answer.url });
        return response;
      };
    })();
    """

    private func startEngine() {
        guard let folder = files.shipped, FileManager.default.fileExists(atPath: folder.appendingPathComponent("engine.html").path) else {
            state = .failed("The app was built without NeuroClaw's own files (scripts/release/stage-ios.mjs).")
            return
        }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addUserScript(WKUserScript(source: Self.bridge, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addScriptMessageHandler(EngineFetch(), contentWorld: .page, name: "ncFetch")
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 1, height: 1), configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self
        web.isUserInteractionEnabled = false
        web.accessibilityElementsHidden = true
        engine = web
        attachEngine()
        web.loadFileURL(folder.appendingPathComponent("engine.html"), allowingReadAccessTo: folder)
    }

    /// iOS slows down a web view that is in no window, so the engine sits behind the app's own screen, one point large.
    private func attachEngine() {
        guard let engine, engine.window == nil else { return }
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        (windows.first { $0.isKeyWindow } ?? windows.first)?.insertSubview(engine, at: 0)
    }

    private func restartEngine() {
        connections.values.forEach { $0.cancel() }
        connections.removeAll()
        engine?.removeFromSuperview()
        engine?.configuration.userContentController.removeAllScriptMessageHandlers()
        engine = nil
        engineUp = false
        state = .starting
    }

    private func settleState() {
        if engineUp && port != 0 { state = .ready }
    }

    // MARK: - The local address: one request per connection, answered by the JavaScript server

    private func listen(on wanted: UInt16) {
        do {
            let parameters = NWParameters.tcp
            parameters.allowLocalEndpointReuse = true
            // The same port every time when it is free: a page's saved settings belong to its address.
            parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: NWEndpoint.Port(rawValue: wanted) ?? .any)
            let made = try NWListener(using: parameters)
            made.newConnectionHandler = { [weak self] connection in self?.receive(connection) }
            made.stateUpdateHandler = { [weak self, weak made] state in
                Task { @MainActor in
                    guard let self, let made, self.listener === made else { return }
                    switch state {
                    case .ready:
                        guard let port = made.port?.rawValue else { return }
                        self.port = port
                        self.defaults.set(Int(port), forKey: "phoneServerPort")
                        self.settleState()
                    case .failed(let error):
                        made.cancel()
                        self.listener = nil
                        if wanted != 0 { self.listen(on: 0) } else { self.state = .failed("The app could not open its own address: \(error.localizedDescription)") }
                    default: break
                    }
                }
            }
            listener = made
            made.start(queue: queue)
        } catch {
            state = .failed("The app could not open its own address: \(error.localizedDescription)")
        }
    }

    nonisolated private func receive(_ connection: NWConnection) {
        connection.start(queue: queue)
        var buffer = Data()
        func more() {
            connection.receive(minimumIncompleteLength: 1, maximumLength: 262_144) { [weak self] data, _, finished, error in
                guard let self else { connection.cancel(); return }
                if let data { buffer.append(data) }
                switch HTTPRequest.parse(buffer) {
                case .complete(let request): Task { @MainActor in self.answer(request, connection) }
                case .bad: connection.cancel()
                case .partial: if finished || error != nil { connection.cancel() } else { more() }
                }
            }
        }
        more()
    }

    private func answer(_ request: HTTPRequest, _ connection: NWConnection) {
        if request.path == "/__nc_open" {
            let items = URLComponents(string: request.target)?.queryItems ?? []
            guard same(items.first { $0.name == "t" }?.value) else { refuse(connection); return }
            let to = items.first { $0.name == "to" }?.value ?? "/"
            let safe = to.hasPrefix("/") && !to.hasPrefix("//") && !to.contains(where: \.isNewline) ? to : "/"
            finish(connection, "HTTP/1.1 302 Found\r\nLocation: \(safe)\r\nSet-Cookie: nc_phone=\(token); Path=/; HttpOnly; SameSite=Strict\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            return
        }
        let cookie = (request.headers["cookie"] ?? "").split(separator: ";").map { $0.trimmingCharacters(in: .whitespaces) }
            .first { $0.hasPrefix("nc_phone=") }.map { String($0.dropFirst("nc_phone=".count)) }
        let host = request.headers["host"] ?? ""
        guard same(cookie), host.hasPrefix("127.0.0.1:") else { refuse(connection); return }
        guard engineUp, let engine else {
            finish(connection, "HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            return
        }
        let id = nextId
        nextId += 1
        connections[id] = connection
        let headers = (try? JSONSerialization.data(withJSONObject: request.headers)).map { String(decoding: $0, as: UTF8.self) } ?? "{}"
        // The answer arrives through the door below ("http.*"), which closes the connection when the response ends.
        Task {
            do {
                _ = try await engine.callAsyncJavaScript(
                    "NeuroClawServer.request(id, method, target, headers, body)",
                    arguments: ["id": id, "method": request.method, "target": request.target, "headers": headers, "body": request.body.base64EncodedString()],
                    contentWorld: .page)
            } catch {
                if let open = connections.removeValue(forKey: id) {
                    finish(open, "HTTP/1.1 500 Internal Server Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                }
            }
        }
    }

    /// Compares every byte whatever differs, so the time taken says nothing about the secret.
    private func same(_ presented: String?) -> Bool {
        let a = Array((presented ?? "").utf8), b = Array(token.utf8)
        guard a.count == b.count else { return false }
        return zip(a, b).reduce(UInt8(0)) { $0 | ($1.0 ^ $1.1) } == 0
    }

    private func refuse(_ connection: NWConnection) {
        finish(connection, "HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nContent-Length: 9\r\nConnection: close\r\n\r\nForbidden")
    }

    private func finish(_ connection: NWConnection, _ text: String = "") {
        connection.send(content: text.isEmpty ? nil : Data(text.utf8), contentContext: .finalMessage, isComplete: true,
                        completion: .contentProcessed { _ in connection.cancel() })
    }

    // MARK: - The door the JavaScript uses (mobile/server/src/shims/host.ts)

    private func handle(_ op: String, _ args: [String: Any]) throws -> Any {
        switch op {
        case "log":
            if args["level"] as? String != "info" { NSLog("NeuroClaw: %@", args["message"] as? String ?? "") }
        case "ready":
            engineUp = true
            settleState()
        case "failed":
            state = .failed(args["error"] as? String ?? "The engine did not start.")
        case "http.head":
            guard let connection = connections[args["id"] as? Int ?? 0] else { break }
            var head = "HTTP/1.1 \(args["status"] as? Int ?? 500) \(args["message"] as? String ?? "OK")\r\n"
            for (name, value) in args["headers"] as? [String: Any] ?? [:] {
                // No keep-alive: the end of the body is the end of the connection, so a streamed reply needs no framing.
                if ["connection", "transfer-encoding"].contains(name.lowercased()) { continue }
                for one in value as? [Any] ?? [value] { head += "\(name): \(one)\r\n" }
            }
            head += "Connection: close\r\n\r\n"
            connection.send(content: Data(head.utf8), completion: .idempotent)
        case "http.chunk":
            guard let connection = connections[args["id"] as? Int ?? 0], let data = Data(base64Encoded: args["data"] as? String ?? "") else { break }
            connection.send(content: data, completion: .idempotent)
        case "http.end":
            if let connection = connections.removeValue(forKey: args["id"] as? Int ?? 0) { finish(connection) }
        default:
            guard op.hasPrefix("fs.") else { throw PhoneFiles.Problem("ENOSYS", "unknown host call \(op)") }
            return try files.run(op, args)
        }
        return NSNull()
    }

    private func door(_ op: String, _ argsJson: String) -> String {
        var result: [String: Any]
        do {
            let args = try JSONSerialization.jsonObject(with: Data(argsJson.utf8)) as? [String: Any] ?? [:]
            result = ["ok": true, "value": try handle(op, args)]
        } catch let problem as PhoneFiles.Problem {
            result = ["ok": false, "code": problem.code, "message": problem.message]
        } catch {
            result = ["ok": false, "code": "EIO", "message": error.localizedDescription]
        }
        guard let data = try? JSONSerialization.data(withJSONObject: result) else { return #"{"ok":false,"code":"EIO","message":"unreadable answer"}"# }
        return String(decoding: data, as: UTF8.self)
    }
}

extension PhoneServer: WKUIDelegate, WKNavigationDelegate {
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        completionHandler(webView === engine && frame.isMainFrame ? door(prompt, defaultText ?? "{}") : nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // start() reports back through the door ("ready" or "failed").
        webView.evaluateJavaScript("typeof NeuroClawServer === 'object' ? (NeuroClawServer.start(), true) : false") { [weak self] value, error in
            guard value as? Bool != true else { return }
            Task { @MainActor in self?.state = .failed("The engine did not load. \(error?.localizedDescription ?? "")") }
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        state = .failed("The engine did not load: \(error.localizedDescription)")
    }

    /// iOS ended the engine, nearly always for memory. Start it again, but not for ever.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === engine else { return }
        restartEngine()
        restarts += 1
        if restarts > 3 { state = .failed("iOS keeps closing the engine, usually because the phone is short of memory. Close other apps and try again.") }
        else { startEngine() }
    }
}

/// One HTTP request, once all of it has arrived.
struct HTTPRequest {
    enum Outcome { case partial, bad, complete(HTTPRequest) }

    let method: String
    let target: String
    let headers: [String: String]
    let body: Data
    var path: String { String(target.prefix { $0 != "?" }) }

    static func parse(_ data: Data) -> Outcome {
        guard let split = data.range(of: Data("\r\n\r\n".utf8)) else { return data.count > 65_536 ? .bad : .partial }
        let lines = String(decoding: data[..<split.lowerBound], as: UTF8.self).components(separatedBy: "\r\n")
        let first = lines[0].split(separator: " ")
        guard first.count >= 2 else { return .bad }
        var headers: [String: String] = [:]
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":") else { continue }
            headers[line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        }
        let length = Int(headers["content-length"] ?? "0") ?? -1
        guard (0...(64 * 1024 * 1024)).contains(length) else { return .bad }
        let body = data[split.upperBound...]
        guard body.count >= length else { return .partial }
        return .complete(HTTPRequest(method: String(first[0]), target: String(first[1]), headers: headers, body: Data(body.prefix(length))))
    }
}

/// The engine's own `fetch`, made by the app (see `bridge` above). Web addresses only.
final class EngineFetch: NSObject, WKScriptMessageHandlerWithReply {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let ask = message.body as? [String: Any], let text = ask["url"] as? String, let url = URL(string: text),
              ["http", "https"].contains(url.scheme?.lowercased() ?? "") else {
            replyHandler(nil, "Only web addresses can be fetched.")
            return
        }
        var request = URLRequest(url: url, timeoutInterval: 60)
        request.httpMethod = ask["method"] as? String ?? "GET"
        for (name, value) in ask["headers"] as? [String: String] ?? [:] { request.setValue(value, forHTTPHeaderField: name) }
        if let body = ask["body"] as? String, !body.isEmpty { request.httpBody = Data(base64Encoded: body) }
        let stayPut = (ask["redirect"] as? String ?? "follow") != "follow"
        let session = URLSession(configuration: .ephemeral, delegate: stayPut ? NoRedirect() : nil, delegateQueue: nil)
        session.dataTask(with: request) { data, response, error in
            DispatchQueue.main.async {
                guard let http = response as? HTTPURLResponse else {
                    replyHandler(nil, error?.localizedDescription ?? "No answer.")
                    return
                }
                var headers: [String: String] = [:]
                for (name, value) in http.allHeaderFields {
                    let key = "\(name)".lowercased()
                    // The body is handed over already unpacked.
                    if key != "content-encoding" && key != "content-length" { headers[key] = "\(value)" }
                }
                replyHandler(["status": http.statusCode, "headers": headers, "url": http.url?.absoluteString ?? text,
                              "body": (data ?? Data()).base64EncodedString()], nil)
            }
        }.resume()
        session.finishTasksAndInvalidate()
    }

    private final class NoRedirect: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
    }
}
