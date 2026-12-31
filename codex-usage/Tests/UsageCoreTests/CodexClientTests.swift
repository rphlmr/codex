import Darwin
import Foundation
import Testing
@testable import UsageCore

private struct FakeCLI {
    let directory: URL
    let executable: URL

    init(body: String) throws {
        directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        executable = directory.appending(path: "codex")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let script = "#!/usr/bin/python3\nimport json, sys, time, os, signal\n" + body
        try Data(script.utf8).write(to: executable)
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: executable.path)
    }

    func remove() throws {
        try FileManager.default.removeItem(at: directory)
    }
}

private let handshake = """
assert sys.argv[1:4] == ['app-server', '--listen', 'stdio://']
request = json.loads(sys.stdin.readline())
assert request['method'] == 'initialize'
print(json.dumps({'id': request['id'], 'result': {'userAgent': 'fixture'}}), flush=True)
assert json.loads(sys.stdin.readline())['method'] == 'initialized'
request = json.loads(sys.stdin.readline())
assert request == {'id': 2, 'method': 'account/read', 'params': {'refreshToken': False}}
home = os.environ.get('CODEX_HOME', '')
if home.startswith(os.path.dirname(__file__) + '/'):
    email = {'.codex-2': 'second', '.codex-3': 'third', '.codex-4': 'personal'}.get(os.path.basename(home), 'first') + '@example.org'
    print(json.dumps({'id': 2, 'result': {'account': {'email': email}}}), flush=True)
else:
    print(json.dumps({'id': 2, 'error': {'code': -32601, 'message': 'Unsupported'}}), flush=True)
request = json.loads(sys.stdin.readline())
assert request == {'id': 3, 'method': 'account/rateLimits/read'}

"""

@Test func clientCompletesHandshakeAndIgnoresNotifications() async throws {
    let cli = try FakeCLI(body: handshake + """
    print(json.dumps({'method': 'account/rateLimits/updated', 'params': {}}), flush=True)
    payload = json.dumps({'id': 3, 'result': {'rateLimits': {'primary': {
        'usedPercent': 32, 'windowDurationMins': 300, 'resetsAt': 1900000000}}}})
    sys.stdout.write(payload[:12]); sys.stdout.flush()
    time.sleep(0.01)
    print(payload[12:], flush=True)
    sys.stdin.read()
    """)
    defer {
        try? cli.remove()
    }

    let snapshot = try await CodexClient(executable: cli.executable).fetch()

    #expect(snapshot.email == nil)
    #expect(snapshot.buckets.first?.limits.primary?.usedPercent == 32)
    #expect(snapshot.buckets.first?.limits.primary?.windowDurationMins == 300)
}

@Test func clientReportsMissingSignIn() async throws {
    let cli = try FakeCLI(body: handshake + """
    print(json.dumps({'id': 3, 'error': {'code': -32000,
        'message': 'ChatGPT authentication required'}}), flush=True)
    sys.stdin.read()
    """)
    defer {
        try? cli.remove()
    }

    await #expect(throws: UsageFailure.signInRequired) {
        try await CodexClient(executable: cli.executable).fetch()
    }
}

@Test func clientTimesOutAndReapsUnresponsiveChild() async throws {
    let cli = try FakeCLI(body: """
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    with open(os.path.join(os.path.dirname(__file__), 'pid'), 'w') as f:
        f.write(str(os.getpid()))
    time.sleep(30)
    """)
    defer {
        try? cli.remove()
    }

    await #expect(throws: UsageFailure.timeout) {
        try await CodexClient(executable: cli.executable, timeout: 2).fetch()
    }

    let pid = try String(contentsOf: cli.directory.appending(path: "pid"), encoding: .utf8)
    let processID = try #require(Int32(pid))
    #expect(kill(processID, 0) == -1)
}

@Test func cancellationTerminatesTheRequest() async throws {
    let cli = try FakeCLI(body: "time.sleep(30)\n")
    defer {
        try? cli.remove()
    }
    let request = Task {
        try await CodexClient(executable: cli.executable).fetch()
    }

    try await Task.sleep(for: .milliseconds(100))
    request.cancel()

    await #expect(throws: CancellationError.self) {
        try await request.value
    }
}

@Test func malformedProtocolOutputIsRejected() async throws {
    let cli = try FakeCLI(body: "print('not-json', flush=True)\nsys.stdin.read()\n")
    defer {
        try? cli.remove()
    }

    await #expect(throws: UsageFailure.invalidResponse) {
        try await CodexClient(executable: cli.executable).fetch()
    }
}

@Test func excessiveProtocolOutputIsBounded() async throws {
    let cli = try FakeCLI(body: "sys.stdout.write('x' * 1100000)\nsys.stdout.flush()\nsys.stdin.read()\n")
    defer {
        try? cli.remove()
    }

    await #expect(throws: UsageFailure.invalidResponse) {
        try await CodexClient(executable: cli.executable).fetch()
    }
}

@Test func profilesFollowDesktopOrderAndKeepRequestsSeparate() async throws {
    let cli = try FakeCLI(body: handshake + """
    home = os.path.basename(os.environ['CODEX_HOME'])
    used = {'.codex': 12, '.codex-2': 77, '.codex-3': 49, '.codex-4': 9}[home]
    print(json.dumps({'id': 3, 'result': {'rateLimits': {'primary': {
        'usedPercent': used, 'windowDurationMins': 300, 'resetsAt': 1900000000}}}}), flush=True)
    sys.stdin.read()
    """)
    defer { try? cli.remove() }
    let secondary = cli.directory.appending(path: ".codex-2")
    #expect(UsageProfile.discover(userHome: cli.directory, configuredHome: nil).count == 1)
    try FileManager.default.createDirectory(at: secondary, withIntermediateDirectories: false)
    let pair = UsageProfile.discover(userHome: cli.directory, configuredHome: secondary.path)
    #expect(pair.map(\.name) == ["Codex", "Codex 2"])
    let third = cli.directory.appending(path: ".codex-3")
    try FileManager.default.createDirectory(at: third, withIntermediateDirectories: false)
    let profiles = UsageProfile.discover(userHome: cli.directory, configuredHome: third.path)
    #expect(profiles.map(\.name) == ["Codex", "Codex 2", "Codex 3"])
    #expect(UsageProfile.discover(userHome: cli.directory, configuredHome: secondary.path).map(\.id)
        == profiles.map(\.id))
    let personal = cli.directory.appending(path: ".codex-4")
    try FileManager.default.createDirectory(at: personal, withIntermediateDirectories: false)
    let all = UsageProfile.discover(userHome: cli.directory, configuredHome: personal.path)
    #expect(all.map(\.name) == ["Codex", "Codex 2", "Codex 3", "Codex Perso"])
    #expect(all.map(\.id) == profiles.map(\.id) + [personal.path])
    let client = CodexClient(executable: cli.executable)
    async let first = client.fetch(home: profiles[0].home)
    async let second = client.fetch(home: profiles[1].home)
    async let last = client.fetch(home: profiles[2].home)
    async let fourth = client.fetch(home: all[3].home)
    let snapshots = try await [first, second, last, fourth]
    #expect(snapshots.map(\.email) == ["first@example.org", "second@example.org", "third@example.org", "personal@example.org"])
    #expect(snapshots.map { $0.remainingUsage?.percent } == [88, 23, 51, 91])
}
