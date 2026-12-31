import Foundation

/// The files NeuroClaw's engine sees on the iPhone (the "fs." half of the door in PhoneServer.swift; the same rules as
/// PhoneServer.kt): /phone/home and /phone/tmp are this app's private storage, /phone/app is what ships in the app and
/// cannot be changed, and nothing else exists.
final class PhoneFiles {
    /// An error with the code Node uses, because the engine branches on it.
    struct Problem: Error {
        let code: String
        let message: String
        init(_ code: String, _ message: String) { self.code = code; self.message = message }
    }

    /// The folder scripts/release/stage-ios.mjs puts in the app.
    let shipped = Bundle.main.url(forResource: "PhoneFiles", withExtension: nil)
    private let fm = FileManager.default
    private let home: URL
    private let tmp: URL

    init() {
        home = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("phone-home", isDirectory: true)
        tmp = fm.temporaryDirectory.appendingPathComponent("phone-tmp", isDirectory: true)
        for folder in [home, tmp] { try? fm.createDirectory(at: folder, withIntermediateDirectories: true) }
    }

    /// "/phone/home/../x" and the like, resolved before anything is looked at, so ".." cannot leave the app's folders.
    static func normalize(_ path: String) -> String {
        var out: [Substring] = []
        for part in path.split(separator: "/") where part != "." {
            if part == ".." { _ = out.popLast() } else { out.append(part) }
        }
        return "/" + out.joined(separator: "/")
    }

    private func real(_ virtual: String, write: Bool = false) throws -> URL {
        let path = Self.normalize(virtual)
        func under(_ root: String, _ folder: URL) -> URL? {
            if path == root { return folder }
            return path.hasPrefix(root + "/") ? folder.appendingPathComponent(String(path.dropFirst(root.count + 1))) : nil
        }
        if let url = under("/phone/home", home) ?? under("/phone/tmp", tmp) { return url }
        if let shipped, let url = under("/phone/app", shipped.appendingPathComponent("app")) {
            if write { throw Problem("EACCES", "the app's own files are read-only") }
            return url
        }
        throw Problem(write && (path == "/" || path == "/phone") ? "EACCES" : "ENOENT", "outside the app")
    }

    /// "file", "dir", or nil when there is nothing there.
    private func kind(_ url: URL) -> String? {
        var folder: ObjCBool = false
        return fm.fileExists(atPath: url.path, isDirectory: &folder) ? (folder.boolValue ? "dir" : "file") : nil
    }

    private func existingFile(_ url: URL) throws -> URL {
        switch kind(url) {
        case "file": return url
        case "dir": throw Problem("EISDIR", "is a directory")
        default: throw Problem("ENOENT", "no such file")
        }
    }

    private func needParent(_ url: URL) throws {
        if kind(url.deletingLastPathComponent()) != "dir" { throw Problem("ENOENT", "no such directory") }
    }

    func run(_ op: String, _ args: [String: Any]) throws -> Any {
        let path = args["path"] as? String ?? ""
        func flag(_ name: String) -> Bool { args[name] as? Bool ?? false }
        func bytes() throws -> Data {
            guard let data = Data(base64Encoded: args["data"] as? String ?? "") else { throw Problem("EINVAL", "unreadable data") }
            return data
        }
        let isRoot = Self.normalize(path) == "/phone"

        switch op {
        case "fs.stat":
            if isRoot { return ["kind": "dir", "size": 0, "mtimeMs": 0] as [String: Any] }
            let url = try real(path)
            guard let kind = kind(url) else { throw Problem("ENOENT", "no such file or directory") }
            let facts = try fm.attributesOfItem(atPath: url.path)
            let changed = (facts[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
            return ["kind": kind, "size": kind == "dir" ? 0 : (facts[.size] as? Int ?? 0), "mtimeMs": (changed * 1000).rounded()] as [String: Any]

        case "fs.readdir":
            if isRoot { return ["home", "tmp", "app"].map { ["name": $0, "kind": "dir"] } }
            let url = try real(path)
            guard let kind = kind(url) else { throw Problem("ENOENT", "no such directory") }
            if kind != "dir" { throw Problem("ENOTDIR", "not a directory") }
            return try fm.contentsOfDirectory(atPath: url.path).map { ["name": $0, "kind": self.kind(url.appendingPathComponent($0)) ?? "file"] }

        case "fs.read":
            return try Data(contentsOf: existingFile(real(path))).base64EncodedString()

        case "fs.readRange":
            let handle = try FileHandle(forReadingFrom: existingFile(real(path)))
            defer { try? handle.close() }
            try handle.seek(toOffset: UInt64(max(0, args["pos"] as? Int ?? 0)))
            return (try handle.read(upToCount: max(0, args["len"] as? Int ?? 0)) ?? Data()).base64EncodedString()

        case "fs.write":
            let url = try real(path, write: true)
            if kind(url) == "dir" { throw Problem("EISDIR", "is a directory") }
            try needParent(url)
            if flag("append"), kind(url) == "file" {
                let handle = try FileHandle(forWritingTo: url)
                defer { try? handle.close() }
                try handle.seekToEnd()
                try handle.write(contentsOf: bytes())
            } else {
                try bytes().write(to: url)
            }

        case "fs.writeAt":
            let handle = try FileHandle(forUpdating: existingFile(real(path, write: true)))
            defer { try? handle.close() }
            try handle.seek(toOffset: UInt64(max(0, args["pos"] as? Int ?? 0)))
            try handle.write(contentsOf: bytes())

        case "fs.mkdir":
            let url = try real(path, write: true)
            let there = kind(url)
            if flag("recursive") {
                if there == "file" { throw Problem("EEXIST", "file exists") }
                if there == nil { try fm.createDirectory(at: url, withIntermediateDirectories: true) }
            } else {
                if there != nil { throw Problem("EEXIST", "file exists") }
                try needParent(url)
                try fm.createDirectory(at: url, withIntermediateDirectories: false)
            }

        case "fs.rm":
            let url = try real(path, write: true)
            guard let kind = kind(url) else {
                if flag("force") { break }
                throw Problem("ENOENT", "no such file or directory")
            }
            if kind == "dir" {
                if flag("filesOnly") { throw Problem("EISDIR", "is a directory") }
                if !flag("recursive") {
                    if !flag("dirsOnly") { throw Problem("EISDIR", "is a directory") }
                    if try !fm.contentsOfDirectory(atPath: url.path).isEmpty { throw Problem("ENOTEMPTY", "directory not empty") }
                }
            } else if flag("dirsOnly") {
                throw Problem("ENOTDIR", "not a directory")
            }
            try fm.removeItem(at: url)

        case "fs.rename":
            let from = try real(args["from"] as? String ?? "", write: true)
            let to = try real(args["to"] as? String ?? "", write: true)
            if kind(from) == nil { throw Problem("ENOENT", "no such file or directory") }
            try needParent(to)
            // rename(2) replaces the target in one step, which FileManager's move does not.
            if rename(from.path, to.path) != 0 {
                throw Problem(errno == ENOTEMPTY ? "ENOTEMPTY" : errno == EISDIR ? "EISDIR" : errno == ENOTDIR ? "ENOTDIR" : "EIO", String(cString: strerror(errno)))
            }

        case "fs.copy":
            let from = try existingFile(real(args["from"] as? String ?? ""))
            let to = try real(args["to"] as? String ?? "", write: true)
            try needParent(to)
            try Data(contentsOf: from).write(to: to)

        case "fs.realpath":
            if !isRoot, try kind(real(path)) == nil { throw Problem("ENOENT", "no such file or directory") }
            return Self.normalize(path)

        case "fs.mkdtemp":
            let made = Self.normalize(args["prefix"] as? String ?? "/phone/tmp/") + PhoneServer.randomHex(4)
            try fm.createDirectory(at: real(made, write: true), withIntermediateDirectories: true)
            return made

        default:
            throw Problem("ENOSYS", "unknown host call \(op)")
        }
        return NSNull()
    }
}
