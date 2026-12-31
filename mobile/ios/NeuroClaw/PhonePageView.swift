import SwiftUI
import UIKit
import WebKit

/// The app's main screen: NeuroClaw's own chat, Settings, Store and the rest, answered by the server inside this app
/// (PhoneServer.swift). No computer, no Safari and no network are involved in showing it.
struct PhoneHomeView: View {
    @ObservedObject private var server = PhoneServer.shared

    var body: some View {
        ZStack {
            Color(red: 0.055, green: 0.055, blue: 0.055).ignoresSafeArea()
            switch server.state {
            case .ready:
                PhonePageView(port: server.port).ignoresSafeArea(.keyboard)
            case .starting:
                VStack(spacing: 14) {
                    ProgressView()
                    Text("Starting NeuroClaw").font(.headline)
                    Text("It runs on this iPhone. The first start takes a little while.").font(.footnote).foregroundStyle(.secondary)
                }.padding(24)
            case .failed(let reason):
                VStack(spacing: 14) {
                    Text("NeuroClaw did not start").font(.headline)
                    Text(reason).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    Button("Try again") { server.retry() }.buttonStyle(.bordered)
                }.padding(24)
            }
        }
        .onAppear { server.start() }
    }
}

struct PhonePageView: UIViewRepresentable {
    let port: UInt16

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        web.isOpaque = false // no white flash before the page's own dark ground arrives
        web.backgroundColor = .clear
        return web
    }

    /// Opens the chat the first time, and again if the local address had to move.
    func updateUIView(_ web: WKWebView, context: Context) {
        guard context.coordinator.port != port, let url = PhoneServer.shared.openURL("/") else { return }
        context.coordinator.port = port
        web.load(URLRequest(url: url))
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
        var port: UInt16 = 0
        private var saved: [ObjectIdentifier: URL] = [:]

        private func isOurs(_ url: URL) -> Bool { url.scheme == "http" && url.host == "127.0.0.1" && url.port == Int(port) }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { decisionHandler(.cancel); return }
            if action.shouldPerformDownload { decisionHandler(.download); return }
            // Frames inside a page (drawn visuals) and the pages themselves stay; a link to anywhere else opens outside the app.
            if isOurs(url) || ["about", "blob", "data"].contains(url.scheme ?? "") || action.targetFrame?.isMainFrame == false {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
                if action.navigationType == .linkActivated { UIApplication.shared.open(url) }
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            let disposition = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
            decisionHandler(disposition.lowercased().hasPrefix("attachment") || !response.canShowMIMEType ? .download : .allow)
        }

        /// A link that asks for a new window: NeuroClaw's own pages open here, everything else outside.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url {
                if isOurs(url) { webView.load(action.request) } else if ["http", "https"].contains(url.scheme ?? "") { UIApplication.shared.open(url) }
            }
            return nil
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

        // Camera and microphone only for NeuroClaw's own pages; iOS still asks for its own permission.
        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                     type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(origin.host == "127.0.0.1" && frame.isMainFrame ? .grant : .deny)
        }

        // MARK: Questions a page asks. Without these a web view answers "no" by itself.

        private var top: UIViewController? {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            var found = scenes.flatMap(\.windows).first(where: \.isKeyWindow)?.rootViewController
            while let next = found?.presentedViewController { found = next }
            return found
        }

        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            guard let top else { completionHandler(); return }
            let box = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            box.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
            top.present(box, animated: true)
        }

        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            guard let top else { completionHandler(false); return }
            let box = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            box.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
            box.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
            top.present(box, animated: true)
        }

        func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
            guard let top else { completionHandler(nil); return }
            let box = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
            box.addTextField { $0.text = defaultText }
            box.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
            box.addAction(UIAlertAction(title: "OK", style: .default) { [weak box] _ in completionHandler(box?.textFields?.first?.text ?? "") })
            top.present(box, animated: true)
        }

        // MARK: Files a page offers (Settings > Data > Download chats): the share sheet, where "Save to Files" is.

        func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
        func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

        func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let file = folder.appendingPathComponent((suggestedFilename as NSString).lastPathComponent)
            saved[ObjectIdentifier(download)] = file
            completionHandler(file)
        }

        func downloadDidFinish(_ download: WKDownload) {
            guard let file = saved.removeValue(forKey: ObjectIdentifier(download)), let top else { return }
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = top.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 0, height: 0)
            top.present(sheet, animated: true)
        }

        func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) { saved[ObjectIdentifier(download)] = nil }
    }
}
