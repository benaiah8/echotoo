import Foundation
import Capacitor

@objc(EchoStabilityDiagnosticsPlugin)
public class EchoStabilityDiagnosticsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "EchoStabilityDiagnosticsPlugin"
    public let jsName = "EchoStabilityDiagnostics"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "recordEvents", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSnapshot", returnType: CAPPluginReturnPromise),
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

    @objc func clear(_ call: CAPPluginCall) {
        EchoStabilityStore.shared.clear()
        call.resolve()
    }
}
