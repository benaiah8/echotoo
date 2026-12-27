import UIKit
import Capacitor

/// Registers local native Capacitor plugins (PASS IOS1 / IOS2).
class MyViewController: CAPBridgeViewController {
    private var stabilityNavigationProxy: EchoStabilityNavigationProxy?

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(EchoVideoPreparePlugin())
        bridge?.registerPluginInstance(EchoPhotoNormalizePlugin())
        bridge?.registerPluginInstance(EchoLocationPlugin())
        bridge?.registerPluginInstance(EchoVideoUploadPlugin())
        bridge?.registerPluginInstance(EchoStabilityDiagnosticsPlugin())
        #if ECHOTOO_IOS_STABILITY_DIAGNOSTICS
        if stabilityNavigationProxy == nil {
            EchoStabilityStore.shared.noteWebViewInitialized()
            if let webView = bridge?.webView, let current = webView.navigationDelegate {
                let proxy = EchoStabilityNavigationProxy(forwarding: current)
                stabilityNavigationProxy = proxy
                webView.navigationDelegate = proxy
            }
        }
        #endif
        #if ECHOTOO_WKWEBVIEW_INSPECTABLE
        if #available(iOS 16.4, *) {
            bridge?.webView?.isInspectable = true
        }
        #endif
    }
}
