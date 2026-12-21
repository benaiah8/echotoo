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
        let events = call.options["events"] as? [[String: Any]] ?? []
        EchoStabilityStore.shared.appendJsEvents(events)
        call.resolve()
    }

    @objc func getSnapshot(_ call: CAPPluginCall) {
        call.resolve(EchoStabilityStore.shared.snapshot())
    }

    @objc func setIsolationMode(_ call: CAPPluginCall) {
        let mode = call.getString("mode") ?? "normal"
        EchoStabilityStore.shared.selectMode(mode)
        call.resolve()
    }

    @objc func confirmIsolationMode(_ call: CAPPluginCall) {
        let mode = call.getString("mode") ?? "normal"
        EchoStabilityStore.shared.confirmMode(mode)
        call.resolve()
    }

    @objc func setReducedInstrumentation(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? false
        EchoStabilityStore.shared.setReducedInstrumentation(enabled)
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        EchoStabilityStore.shared.clear()
        call.resolve()
    }
}
