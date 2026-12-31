import Foundation

public struct UsageProfile: Identifiable, Sendable {
    public let name: String
    public let home: URL
    public var id: String { home.path }

    public static func discover(
        userHome: URL = FileManager.default.homeDirectoryForCurrentUser,
        configuredHome: String? = ProcessInfo.processInfo.environment["CODEX_HOME"]
    ) -> [Self] {
        let primary = userHome.appending(path: ".codex")
        let configured = configuredHome.flatMap { $0.isEmpty ? nil : URL(filePath: $0) } ?? primary
        let extras = (2...4).compactMap { number -> Self? in
            let home = userHome.appending(path: ".codex-\(number)")
            var directory: ObjCBool = false
            guard FileManager.default.fileExists(atPath: home.path, isDirectory: &directory),
                  directory.boolValue else { return nil }
            return Self(name: number == 4 ? "Codex Perso" : "Codex \(number)", home: home)
        }

        // Keep Desktop order even when launched from a numbered profile.
        let current = configured.resolvingSymlinksInPath().path
        let numbered = extras.contains { $0.home.resolvingSymlinksInPath().path == current }
        var seen = Set<String>()
        return ([Self(name: "Codex", home: numbered ? primary : configured)] + extras)
            .filter { seen.insert($0.home.resolvingSymlinksInPath().path).inserted }
    }
}
