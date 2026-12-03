import Foundation
import Capacitor

@objc(EchoPhotoNormalizePlugin)
public class EchoPhotoNormalizePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "EchoPhotoNormalizePlugin"
    public let jsName = "EchoPhotoNormalize"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "normalize", returnType: CAPPluginReturnPromise)
    ]

    @objc func normalize(_ call: CAPPluginCall) {
        let sourcePath = call.getString("sourcePath") ?? ""
        let maxEdgePx = call.getInt("maxEdgePx")
        let jpegQuality = call.getInt("jpegQuality")
        guard !sourcePath.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              maxEdgePx > 0,
              jpegQuality > 0
        else {
            call.reject(
                "sourcePath, maxEdgePx, and jpegQuality are required",
                "invalid_options"
            )
            return
        }

        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let output = try EchoPhotoNormalizeEngine.normalize(
                    sourcePath: sourcePath,
                    maxEdgePx: maxEdgePx,
                    jpegQuality: jpegQuality
                )
                call.resolve([
                    "uri": output.file.absoluteString,
                    "path": output.file.path,
                    "mimeType": "image/jpeg",
                    "width": output.width,
                    "height": output.height,
                    "sizeBytes": output.sizeBytes
                ])
            } catch let error as EchoPhotoNormalizeError {
                call.reject(error.message, error.code)
            } catch {
                call.reject("Could not process HEIC image", "decode_failed")
            }
        }
    }
}
