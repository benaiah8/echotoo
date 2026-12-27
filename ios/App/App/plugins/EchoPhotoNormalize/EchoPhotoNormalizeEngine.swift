import Foundation
import ImageIO
import UniformTypeIdentifiers

enum EchoPhotoNormalizeError: Error {
    case invalidOptions(String)
    case invalidType
    case decodeFailed
    case ioFailed

    var code: String {
        switch self {
        case .invalidOptions: return "invalid_options"
        case .invalidType: return "invalid_type"
        case .decodeFailed: return "decode_failed"
        case .ioFailed: return "io_failed"
        }
    }

    var message: String {
        switch self {
        case .invalidOptions(let message): return message
        case .invalidType: return "source is not a HEIC or HEIF image"
        case .decodeFailed: return "Could not process HEIC image"
        case .ioFailed: return "Could not write JPEG"
        }
    }
}

enum EchoPhotoNormalizeEngine {
    static let maxEdgeCap = 4096
    static let maxSourceBytes: Int64 = 40 * 1024 * 1024
    private static let outputDirectoryName = "echo-photo-normalize"

    struct Output {
        let file: URL
        let width: Int
        let height: Int
        let sizeBytes: Int64
    }

    static func normalize(sourcePath: String, maxEdgePx: Int, jpegQuality: Int) throws -> Output {
        guard maxEdgePx >= 1, maxEdgePx <= maxEdgeCap else {
            throw EchoPhotoNormalizeError.invalidOptions("maxEdgePx is out of range")
        }
        guard jpegQuality >= 1, jpegQuality <= 100 else {
            throw EchoPhotoNormalizeError.invalidOptions("jpegQuality is out of range")
        }
        let source = try resolveSource(sourcePath)
        let values = try source.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        guard values.isRegularFile == true, let size = values.fileSize, size > 0 else {
            throw EchoPhotoNormalizeError.invalidOptions("source file is missing")
        }
        guard Int64(size) <= maxSourceBytes else {
            throw EchoPhotoNormalizeError.invalidOptions("source file is too large")
        }
        guard isHeifContainer(source) else {
            throw EchoPhotoNormalizeError.invalidType
        }

        let options: [CFString: Any] = [
            kCGImageSourceShouldCache: false
        ]
        guard let imageSource = CGImageSourceCreateWithURL(source as CFURL, options as CFDictionary) else {
            throw EchoPhotoNormalizeError.decodeFailed
        }
        guard isHeifImageSource(imageSource) else {
            throw EchoPhotoNormalizeError.invalidType
        }

        let thumbnailOptions: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: maxEdgePx,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceShouldCache: false
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(imageSource, 0, thumbnailOptions as CFDictionary) else {
            throw EchoPhotoNormalizeError.decodeFailed
        }
        guard image.width > 0, image.height > 0 else {
            throw EchoPhotoNormalizeError.decodeFailed
        }
        let longEdge = max(image.width, image.height)
        guard longEdge <= maxEdgePx else {
            throw EchoPhotoNormalizeError.decodeFailed
        }

        let destination = try makeDestination()
        guard let writer = CGImageDestinationCreateWithURL(
            destination as CFURL,
            UTType.jpeg.identifier as CFString,
            1,
            nil
        ) else {
            try? FileManager.default.removeItem(at: destination)
            throw EchoPhotoNormalizeError.ioFailed
        }
        let quality = CGFloat(jpegQuality) / 100
        CGImageDestinationAddImage(
            writer,
            image,
            [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary
        )
        guard CGImageDestinationFinalize(writer) else {
            try? FileManager.default.removeItem(at: destination)
            throw EchoPhotoNormalizeError.ioFailed
        }
        let written = (try? destination.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        guard written > 0 else {
            try? FileManager.default.removeItem(at: destination)
            throw EchoPhotoNormalizeError.ioFailed
        }
        return Output(file: destination, width: image.width, height: image.height, sizeBytes: Int64(written))
    }

    private static func resolveSource(_ raw: String) throws -> URL {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            throw EchoPhotoNormalizeError.invalidOptions("sourcePath is required")
        }
        let url: URL
        if trimmed.hasPrefix("file:") {
            guard let parsed = URL(string: trimmed), parsed.isFileURL else {
                throw EchoPhotoNormalizeError.invalidOptions("sourcePath is not a file URI")
            }
            url = parsed
        } else if trimmed.contains("://") {
            throw EchoPhotoNormalizeError.invalidOptions("sourcePath must be an app file")
        } else {
            url = URL(fileURLWithPath: trimmed)
        }
        let resolved = url.resolvingSymlinksInPath().standardizedFileURL
        guard isInsideAppStorage(resolved) else {
            throw EchoPhotoNormalizeError.invalidOptions("sourcePath is outside app storage")
        }
        return resolved
    }

    private static func isInsideAppStorage(_ file: URL) -> Bool {
        let path = file.path
        let roots = appStorageRoots()
        return roots.contains { root in
            let base = root.standardizedFileURL.path
            return path == base || path.hasPrefix(base.hasSuffix("/") ? base : base + "/")
        }
    }

    private static func appStorageRoots() -> [URL] {
        var roots: [URL] = []
        if let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first {
            roots.append(caches)
        }
        if let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
            roots.append(documents)
        }
        roots.append(URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true))
        return roots
    }

    private static func makeDestination() throws -> URL {
        guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            throw EchoPhotoNormalizeError.ioFailed
        }
        let directory = caches.appendingPathComponent(outputDirectoryName, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        } catch {
            throw EchoPhotoNormalizeError.ioFailed
        }
        return directory.appendingPathComponent("photo-\(UUID().uuidString).jpg")
    }

    private static func isHeifImageSource(_ source: CGImageSource) -> Bool {
        guard let type = CGImageSourceGetType(source) as String? else { return false }
        let lower = type.lowercased()
        return lower.contains("heic") || lower.contains("heif")
    }

    /// ISO BMFF `ftyp` brands are four raw bytes. Do not decode the header as
    /// ASCII: `meta` and size fields after the brand list often contain bytes
    /// >= 0x80, and Foundation's `.ascii` decode then returns nil.
    private static let heifBrands: Set<[UInt8]> = [
        Array("heic".utf8),
        Array("heix".utf8),
        Array("heim".utf8),
        Array("heis".utf8),
        Array("hevc".utf8),
        Array("hevx".utf8),
        Array("mif1".utf8),
        Array("msf1".utf8),
        Array("heif".utf8),
    ]

    private static func isHeifContainer(_ url: URL) -> Bool {
        guard let handle = try? FileHandle(forReadingFrom: url) else { return false }
        defer { try? handle.close() }
        let prefix = handle.readData(ofLength: 16)
        guard prefix.count >= 16 else { return false }
        let header = [UInt8](prefix)
        guard header[4] == UInt8(ascii: "f"),
              header[5] == UInt8(ascii: "t"),
              header[6] == UInt8(ascii: "y"),
              header[7] == UInt8(ascii: "p")
        else { return false }

        let declaredSize =
            (UInt32(header[0]) << 24) |
            (UInt32(header[1]) << 16) |
            (UInt32(header[2]) << 8) |
            UInt32(header[3])
        let boxLimit: Int
        if declaredSize == 1 {
            return false
        } else if declaredSize == 0 {
            boxLimit = 256
        } else if declaredSize < 16 {
            return false
        } else {
            boxLimit = min(Int(declaredSize), 256)
        }

        var data = prefix
        if boxLimit > prefix.count {
            data.append(handle.readData(ofLength: boxLimit - prefix.count))
        }
        let bytes = [UInt8](data)
        guard bytes.count >= 16 else { return false }

        if brandIsHeif(bytes, offset: 8) { return true }
        var offset = 16
        while offset + 4 <= bytes.count && offset + 4 <= boxLimit {
            if brandIsHeif(bytes, offset: offset) { return true }
            offset += 4
        }
        return false
    }

    private static func brandIsHeif(_ bytes: [UInt8], offset: Int) -> Bool {
        guard offset + 4 <= bytes.count else { return false }
        let brand = [
            asciiLower(bytes[offset]),
            asciiLower(bytes[offset + 1]),
            asciiLower(bytes[offset + 2]),
            asciiLower(bytes[offset + 3]),
        ]
        return heifBrands.contains(brand)
    }

    private static func asciiLower(_ byte: UInt8) -> UInt8 {
        if byte >= 65 && byte <= 90 { return byte + 32 }
        return byte
    }
}
