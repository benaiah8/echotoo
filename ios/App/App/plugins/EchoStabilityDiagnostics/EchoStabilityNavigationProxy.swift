import Foundation
import WebKit

/// Forwards every Capacitor navigation callback and records WebContent termination first.
/// Capacitor still owns recovery: the original handler reloads the WebView.
final class EchoStabilityNavigationProxy: NSObject, WKNavigationDelegate {
    private let forwarding: WKNavigationDelegate

    init(forwarding: WKNavigationDelegate) {
        self.forwarding = forwarding
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        EchoStabilityStore.shared.record(kind: "webview_navigation_start", detail: [:])
        forwarding.webView?(webView, didStartProvisionalNavigation: navigation)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        if forwarding.webView?(webView, decidePolicyFor: navigationAction, decisionHandler: decisionHandler) == nil {
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        forwarding.webView?(webView, didFinish: navigation)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        forwarding.webView?(webView, didFail: navigation, withError: error)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        forwarding.webView?(webView, didFailProvisionalNavigation: navigation, withError: error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        EchoStabilityStore.shared.noteWebContentTerminated()
        forwarding.webViewWebContentProcessDidTerminate?(webView)
    }

    func webView(
        _ webView: WKWebView,
        didReceive challenge: URLAuthenticationChallenge,
        completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
    ) {
        if forwarding.webView?(webView, didReceive: challenge, completionHandler: completionHandler) == nil {
            completionHandler(.rejectProtectionSpace, nil)
        }
    }

    @available(iOS 15.0, *)
    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        // These permission callbacks belong to WKUIDelegate; Capacitor's handler implements both delegates.
        if (forwarding as? WKUIDelegate)?.webView?(
            webView,
            requestMediaCapturePermissionFor: origin,
            initiatedByFrame: frame,
            type: type,
            decisionHandler: decisionHandler
        ) == nil {
            decisionHandler(.grant)
        }
    }

    @available(iOS 15.0, *)
    func webView(
        _ webView: WKWebView,
        requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        if (forwarding as? WKUIDelegate)?.webView?(
            webView,
            requestDeviceOrientationAndMotionPermissionFor: origin,
            initiatedByFrame: frame,
            decisionHandler: decisionHandler
        ) == nil {
            decisionHandler(.grant)
        }
    }
}
