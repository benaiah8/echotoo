import Foundation
import UIKit

/// Native ring buffer. Survives WKWebView reloads because it lives in the app process.
final class EchoStabilityStore {
    static let shared = EchoStabilityStore()

    private let defaultsKey = "echo.stability.diag.v1"
    private let launchKey = "echo.stability.launchCount"
    private let maxEvents = 120
    private let maxBytes = 48_000
    private let queue = DispatchQueue(label: "echo.stability.store")

    private var events: [[String: Any]] = []
    private var seq = 0
    private var launchCount = 0
    private var launchId = ""
    private var documentBootCount = 0
    private var terminationCount = 0
    private var memoryWarningCount = 0
    private var lastTab = ""
    private var lastFeed = ""
    private var selectedMode = "normal"
    private var appliedMode = "normal"
    private var modeActivatedAt = 0
    private var droppedEvents = 0
    private var reducedInstrumentation = false
    private var currentTestStartedAt = 0
    private var controlOutcomes: [String: [String: Any]] = [:]

    private init() {
        load()
    }

    func noteNativeLaunch() {
        queue.sync {
            launchCount += 1
            launchId = UUID().uuidString
            UserDefaults.standard.set(launchCount, forKey: launchKey)
            appendLocked(kind: "native_launch", detail: [
                "launchCount": launchCount,
                "launchId": launchId,
                "nativeAppPhysFootprintBytes": nativeFootprintBytes(),
                "nativeAvailableMemoryBytes": nativeAvailableMemoryBytes(),
            ])
            persistLocked()
        }
    }

    func noteWebViewInitialized() {
        record(kind: "webview_init", detail: [
            "nativeAppPhysFootprintBytes": nativeFootprintBytes(),
        ])
    }

    func noteWebContentTerminated() {
        queue.sync {
            terminationCount += 1
            noteControlOutcomeLocked(mode: appliedMode, survived: false)
            appendLocked(kind: "webcontent_terminated", detail: [
                "terminationCount": terminationCount,
                "appliedMode": appliedMode,
                "selectedMode": selectedMode,
                "appliedControl": appliedMode,
                "selectedControl": selectedMode,
                "launchId": launchId,
                "documentBootCount": documentBootCount,
                "modeActivatedAt": modeActivatedAt,
                "nativeAppPhysFootprintBytes": nativeFootprintBytes(),
                "nativeAvailableMemoryBytes": nativeAvailableMemoryBytes(),
            ])
            persistLocked()
        }
    }

    func record(kind: String, detail: [String: Any]) {
        queue.sync {
            var recorded = detail
            if kind == "memory_warning" {
                memoryWarningCount += 1
                recorded["nativeAppPhysFootprintBytes"] = nativeFootprintBytes()
                recorded["nativeAvailableMemoryBytes"] = nativeAvailableMemoryBytes()
            }
            if kind == "document_boot" { documentBootCount += 1 }
            if let tab = detail["tab"] as? String, !tab.isEmpty { lastTab = tab }
            if let feed = detail["feed"] as? String, !feed.isEmpty { lastFeed = feed }
            appendLocked(kind: kind, detail: sanitize(recorded))
            persistLocked()
        }
    }

    func appendJsEvents(_ raw: [[String: Any]]) {
        queue.sync {
            for item in raw.prefix(24) {
                let kind = String(describing: item["kind"] ?? "js_event")
                let detail = item["detail"] as? [String: Any] ?? [:]
                if kind == "document_boot" { documentBootCount += 1 }
                if let tab = detail["tab"] as? String, !tab.isEmpty { lastTab = tab }
                if let feed = detail["feed"] as? String, !feed.isEmpty { lastFeed = feed }
                appendLocked(kind: kind, detail: sanitize(detail), occurredAt: occurredAt(item["t"]))
            }
            persistLocked()
        }
    }

    func snapshot() -> [String: Any] {
        queue.sync {
            [
                "launchCount": launchCount,
                "launchId": launchId,
                "documentBootCount": documentBootCount,
                "terminationCount": terminationCount,
                "memoryWarningCount": memoryWarningCount,
                "lastTab": lastTab,
                "lastFeed": lastFeed,
                "nativeAppPhysFootprintBytes": nativeFootprintBytes(),
                "nativeAvailableMemoryBytes": nativeAvailableMemoryBytes(),
                "osVersion": UIDevice.current.systemVersion,
                "deviceModel": UIDevice.current.model,
                "selectedMode": selectedMode,
                "appliedMode": appliedMode,
                "selectedControl": selectedMode,
                "appliedControl": appliedMode,
                "modeActivatedAt": modeActivatedAt,
                "currentTestStartedAt": currentTestStartedAt,
                "reducedInstrumentation": reducedInstrumentation,
                "controlOutcomes": controlOutcomes,
                "droppedEvents": droppedEvents,
                "events": events,
            ]
        }
    }

    func selectMode(_ mode: String) {
        queue.sync {
            selectedMode = allowedMode(mode)
            appendLocked(kind: "mode_selected", detail: [
                "selectedMode": selectedMode,
                "appliedMode": appliedMode,
            ])
            persistLocked()
        }
    }

    func confirmMode(_ mode: String) {
        queue.sync {
            let nextMode = allowedMode(mode)
            let recoveringSameTest =
                appliedMode == nextMode && currentTestStartedAt > 0
            appliedMode = nextMode
            modeActivatedAt = Int(Date().timeIntervalSince1970 * 1000)
            if !recoveringSameTest {
                currentTestStartedAt = modeActivatedAt
            }
            noteControlOutcomeLocked(mode: appliedMode, survived: true)
            appendLocked(kind: "mode_applied", detail: [
                "selectedMode": selectedMode,
                "appliedMode": appliedMode,
                "selectedControl": selectedMode,
                "appliedControl": appliedMode,
                "modeActivatedAt": modeActivatedAt,
                "launchId": launchId,
            ])
            persistLocked()
        }
    }

    func clear() {
        queue.sync {
            events = []
            seq = 0
            documentBootCount = 0
            terminationCount = 0
            memoryWarningCount = 0
            lastTab = ""
            lastFeed = ""
            droppedEvents = 0
            controlOutcomes = [:]
            persistLocked()
        }
    }

    func setReducedInstrumentation(_ enabled: Bool) {
        queue.sync {
            reducedInstrumentation = enabled
            appendLocked(kind: "instrumentation_selected", detail: [
                "reducedInstrumentation": reducedInstrumentation,
                "appliedControl": appliedMode,
            ])
            persistLocked()
        }
    }

    private func allowedMode(_ mode: String) -> String {
        switch mode {
        case "minimal", "minimal-rails-off", "minimal-post-observers-off", "minimal-top-bar-off", "minimal-all-off", "host-inert", "home-route-inert", "progressive-inert", "all-off-inner-scroll", "inert-cards", "flat-posts", "no-swiper", "no-key-details-scroller", "corrected-feed-media", "corrected-feed-media-key-details-simplified", "corrected-feed-media-staged-append", "corrected-feed-media-bounded-residency", "original-swiper-feed", "build-78-reference", "static-media-load-states", "full-media-residency", "document-scroll-home", "bare", "shell", "chrome":
            return mode
        default:
            return "normal"
        }
    }

    private func noteControlOutcomeLocked(mode: String, survived: Bool) {
        var outcome = controlOutcomes[mode] ?? [:]
        let activations = (outcome["activations"] as? Int ?? 0) + (survived ? 1 : 0)
        let terminations = (outcome["terminations"] as? Int ?? 0) + (survived ? 0 : 1)
        outcome["activations"] = activations
        outcome["terminations"] = terminations
        outcome["lastAt"] = Int(Date().timeIntervalSince1970 * 1000)
        outcome["lastLaunchId"] = launchId
        controlOutcomes[mode] = outcome
    }

    private func occurredAt(_ raw: Any?) -> Int? {
        if let value = raw as? Int { return value }
        if let value = raw as? Double { return Int(value) }
        if let value = raw as? NSNumber { return value.intValue }
        return nil
    }

    private func appendLocked(kind: String, detail: [String: Any], occurredAt: Int? = nil) {
        seq += 1
        let persistedAt = Int(Date().timeIntervalSince1970 * 1000)
        events.append([
            "seq": seq,
            "t": occurredAt ?? persistedAt,
            "persistedAt": persistedAt,
            "kind": String(kind.prefix(48)),
            "detail": detail,
        ])
        while events.count > maxEvents {
            events.removeFirst()
            droppedEvents += 1
        }
        while encodedSizeLocked() > maxBytes, events.count > 1 {
            events.removeFirst()
            droppedEvents += 1
        }
    }

    private func persistLocked() {
        let payload: [String: Any] = [
            "seq": seq,
            "launchCount": launchCount,
            "launchId": launchId,
            "documentBootCount": documentBootCount,
            "terminationCount": terminationCount,
            "memoryWarningCount": memoryWarningCount,
            "lastTab": lastTab,
            "lastFeed": lastFeed,
            "selectedMode": selectedMode,
            "appliedMode": appliedMode,
            "modeActivatedAt": modeActivatedAt,
            "currentTestStartedAt": currentTestStartedAt,
            "reducedInstrumentation": reducedInstrumentation,
            "controlOutcomes": controlOutcomes,
            "droppedEvents": droppedEvents,
            "events": events,
        ]
        if let data = try? JSONSerialization.data(withJSONObject: payload, options: []) {
            UserDefaults.standard.set(data, forKey: defaultsKey)
        }
    }

    private func load() {
        launchCount = UserDefaults.standard.integer(forKey: launchKey)
        guard let data = UserDefaults.standard.data(forKey: defaultsKey),
              let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return }
        seq = payload["seq"] as? Int ?? 0
        documentBootCount = payload["documentBootCount"] as? Int ?? 0
        terminationCount = payload["terminationCount"] as? Int ?? 0
        memoryWarningCount = payload["memoryWarningCount"] as? Int ?? 0
        lastTab = payload["lastTab"] as? String ?? ""
        lastFeed = payload["lastFeed"] as? String ?? ""
        selectedMode = allowedMode(payload["selectedMode"] as? String ?? "normal")
        appliedMode = allowedMode(payload["appliedMode"] as? String ?? "normal")
        modeActivatedAt = payload["modeActivatedAt"] as? Int ?? 0
        currentTestStartedAt = payload["currentTestStartedAt"] as? Int ?? modeActivatedAt
        reducedInstrumentation = payload["reducedInstrumentation"] as? Bool ?? false
        controlOutcomes = payload["controlOutcomes"] as? [String: [String: Any]] ?? [:]
        droppedEvents = payload["droppedEvents"] as? Int ?? 0
        launchId = payload["launchId"] as? String ?? ""
        events = payload["events"] as? [[String: Any]] ?? []
    }

    private func encodedSizeLocked() -> Int {
        (try? JSONSerialization.data(withJSONObject: events, options: []).count) ?? 0
    }

    private func sanitize(_ detail: [String: Any]) -> [String: Any] {
        var out: [String: Any] = [:]
        for (key, value) in detail.prefix(48) {
            let safeKey = String(key.prefix(32))
            let lowered = safeKey.lowercased()
            if lowered.contains("token") || lowered.contains("password") || lowered.contains("secret")
                || lowered.contains("authorization") || lowered.contains("email") || lowered.contains("caption")
                || lowered.contains("latitude") || lowered.contains("longitude") || lowered.contains("userid") {
                continue
            }
            if let text = value as? String {
                out[safeKey] = String(text.prefix(160))
            } else if let number = value as? NSNumber {
                if CFGetTypeID(number) == CFBooleanGetTypeID() {
                    out[safeKey] = number.boolValue
                } else if CFNumberIsFloatType(number) {
                    out[safeKey] = number.doubleValue
                } else {
                    out[safeKey] = number.intValue
                }
            }
        }
        return out
    }

    private func nativeFootprintBytes() -> Int {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
        let result = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
            }
        }
        guard result == KERN_SUCCESS else { return -1 }
        return Int(info.phys_footprint)
    }

    private func nativeAvailableMemoryBytes() -> Int {
        Int(os_proc_available_memory())
    }
}
