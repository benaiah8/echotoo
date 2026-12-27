import Foundation
import CoreLocation
import Capacitor

/// Foreground one-shot location. Does not start background updates.
@objc(EchoLocationPlugin)
public class EchoLocationPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "EchoLocationPlugin"
    public let jsName = "EchoLocation"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "checkPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getCurrentPosition", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise)
    ]

    private let manager = CLLocationManager()
    private var permissionCall: CAPPluginCall?
    private var positionCall: CAPPluginCall?
    private var timeoutWork: DispatchWorkItem?
    private var maximumAgeMs: Double = 60_000

    override public func load() {
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        manager.pausesLocationUpdatesAutomatically = true
    }

    @objc func checkPermission(_ call: CAPPluginCall) {
        call.resolve(permissionPayload())
    }

    @objc func requestPermission(_ call: CAPPluginCall) {
        let status = currentStatus()
        if status != .notDetermined {
            call.resolve(permissionPayload())
            return
        }
        permissionCall = call
        manager.requestWhenInUseAuthorization()
    }

    @objc func getCurrentPosition(_ call: CAPPluginCall) {
        cancelPosition(reject: true, code: "cancelled", message: "A newer location request replaced this one.")
        if !CLLocationManager.locationServicesEnabled() {
            call.reject("Location services are off.", "unavailable")
            return
        }
        let status = currentStatus()
        if status == .denied || status == .restricted {
            call.reject("Location permission is off.", "denied")
            return
        }
        positionCall = call
        maximumAgeMs = Double(call.getInt("maximumAgeMs") ?? 60_000)
        if call.getBool("highAccuracy") == true {
            manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
        } else {
            manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        }
        if status == .notDetermined {
            manager.requestWhenInUseAuthorization()
            return
        }
        beginAcquisition(call)
    }

    @objc func cancel(_ call: CAPPluginCall) {
        cancelPosition(reject: true, code: "cancelled", message: "Location request cancelled.")
        call.resolve()
    }

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if let permissionCall {
            self.permissionCall = nil
            permissionCall.resolve(permissionPayload())
        }
        guard let positionCall else { return }
        let status = currentStatus()
        if status == .notDetermined { return }
        if status == .denied || status == .restricted {
            self.positionCall = nil
            positionCall.reject("Location permission is off.", "denied")
            return
        }
        beginAcquisition(positionCall)
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let positionCall, let location = locations.last else { return }
        let ageMs = abs(location.timestamp.timeIntervalSinceNow) * 1000
        if maximumAgeMs >= 0 && ageMs > maximumAgeMs && locations.count == 1 {
            manager.requestLocation()
            return
        }
        finishPosition()
        positionCall.resolve([
            "latitude": location.coordinate.latitude,
            "longitude": location.coordinate.longitude,
            "accuracyMeters": location.horizontalAccuracy
        ])
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        guard let positionCall else { return }
        finishPosition()
        let clError = error as? CLError
        if clError?.code == .denied {
            positionCall.reject("Location permission is off.", "denied")
            return
        }
        positionCall.reject("Location is unavailable.", "unavailable")
    }

    private func beginAcquisition(_ call: CAPPluginCall) {
        let timeoutMs = call.getInt("timeoutMs") ?? 10_000
        timeoutWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, let pending = self.positionCall else { return }
            self.finishPosition()
            pending.reject("Location took too long.", "timeout")
        }
        timeoutWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(timeoutMs), execute: work)
        manager.requestLocation()
    }

    private func cancelPosition(reject: Bool, code: String, message: String) {
        timeoutWork?.cancel()
        timeoutWork = nil
        manager.stopUpdatingLocation()
        guard let pending = positionCall else { return }
        positionCall = nil
        if reject {
            pending.reject(message, code)
        }
    }

    private func finishPosition() {
        timeoutWork?.cancel()
        timeoutWork = nil
        positionCall = nil
    }

    private func currentStatus() -> CLAuthorizationStatus {
        if #available(iOS 14.0, *) {
            return manager.authorizationStatus
        }
        return CLLocationManager.authorizationStatus()
    }

    private func permissionPayload() -> [String: Any] {
        let status: String
        switch currentStatus() {
        case .authorizedAlways, .authorizedWhenInUse:
            status = "granted"
        case .denied:
            status = "denied"
        case .restricted:
            status = "restricted"
        case .notDetermined:
            status = "prompt"
        @unknown default:
            status = "prompt"
        }
        return [
            "status": status,
            "servicesEnabled": CLLocationManager.locationServicesEnabled()
        ]
    }
}
