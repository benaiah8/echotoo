import Foundation
import Capacitor

@objc(EchoStabilityDiagnosticsPlugin)
public class EchoStabilityDiagnosticsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "EchoStabilityDiagnosticsPlugin"
    public let jsName = "EchoStabilityDiagnostics"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "recordEvents", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSnapshot", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setIsolationMode", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "confirmIsolationMode", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setReducedInstrumentation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
    ]

    @objc func recordEvents(_ call: CAPPluginCall) {
        #if ECHOTOO_IOS_STABILITY_DIAGNOSTICS
        let events = call.options["events"] as? [[String: Any]] ?? []
        EchoStabilityStore.shared.appendJsEvents(events)
        #endif
        call.resolve()
    }

    @objc func getSnapshot(_ call: CAPPluginCall) {
        #if ECHOTOO_IOS_STABILITY_DIAGNOSTICS
        call.resolve(EchoStabilityStore.shared.snapshot())
        #else
        call.resolve([
            "selectedMode": "normal",
            "appliedMode": "normal",
            "events": [],
        ])
        #endif
    }

    @objc func setIsolationMode(_ call: CAPPluginCall) {
        #if ECHOTOO_IOS_STABILITY_DIAGNOSTICS
        let mode = call.getString("mode") ?? "normal"
        EchoStabilityStore.shared.selectMode(mode)
        #endif
        call.resolve()
    }

    @objc func confirmIsolationMode(_ call: CAPPluginCall) {
        #if ECHOTOO_IOS_STABILITY_DIAGNOSTICS
        let mode = call.getString("mode") ?? "normal"
        EchoStabilityStore.shared.confirmMode(mode)
        #endif
        call.resolve()
    }

    @objc func setReducedInstrumentation(_ call: CAPPluginCall) {
        #if ECHOTOO_IOS_STABILITY_DIAGNOSTICS
        let enabled = call.getBool("enabled") ?? false
        EchoStabilityStore.shared.setReducedInstrumentation(enabled)
        #endif
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        #if ECHOTOO_IOS_STABILITY_DIAGNOSTICS
        EchoStabilityStore.shared.clear()
        #endif
        call.resolve()
    }
}
