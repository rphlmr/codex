import AppKit
import SwiftUI
import UsageCore

struct UsageView: View {
    let store: UsageStore
    let demo: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Codex Usage")
                .font(.headline)

            TimelineView(.periodic(from: .now, by: 30)) { context in
                ViewThatFits(in: .vertical) {
                    accounts(now: context.date).fixedSize(horizontal: false, vertical: true)
                    ScrollView { accounts(now: context.date) }
                        .frame(height: 440)
                }
                .frame(maxHeight: 480)
            }
            .fixedSize(horizontal: false, vertical: true)

            Divider()

            TimelineView(.periodic(from: .now, by: 30)) { context in
                Button {
                    store.send(.refresh)
                } label: {
                    HStack {
                        Text(store.isLoading ? "Refreshing…" : "Refresh")

                        Spacer()

                        if store.accounts.count == 1, let account = store.accounts.first {
                            updated(account.state, now: context.date)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .contentShape(.rect)
                }
                .buttonStyle(MenuActionStyle())
                .disabled(store.isLoading)
                .keyboardShortcut("r")
                .accessibilityLabel("Refresh usage")
                .help("Refresh usage for all accounts. Refreshes every 5 minutes.")
            }

            if demo {
                Text("Preview · sample data")
                    .font(.caption)
                    .foregroundStyle(.primary)
            }

            Divider()

            Button {
                store.send(.stop)
                NSApplication.shared.terminate(nil)
            } label: {
                HStack {
                    Text("Quit Codex Usage")
                    Spacer()
                }
            }
            .buttonStyle(MenuActionStyle())
            .keyboardShortcut("q")
        }
        .padding(12)
        .frame(width: 280)
        .glassEffect(.regular, in: .rect(cornerRadius: 12))
        .containerBackground(.clear, for: .window)
    }

    private func accounts(now: Date) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(store.accounts, id: \.name) { account in
                let state = account.state
                if store.accounts.count > 1 {
                    if account !== store.accounts.first { Divider() }
                    HStack {
                        Text(account.name).font(.headline)
                        Spacer()
                        updated(state, now: now)
                    }
                }
                if let snapshot = state.snapshot {
                    if let email = snapshot.email {
                        Text(verbatim: email)
                            .font(.subheadline.weight(.medium))
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .help(email)
                            .accessibilityLabel(email)
                    }
                    usage(snapshot, now: max(now, snapshot.fetchedAt))
                }
                if let failure = state.failure {
                    Text(failure == .signInRequired ? "Sign in to \(account.name) and refresh." : failure.message)
                        .font(.callout)
                        .textSelection(.enabled)
                } else if state.snapshot == nil {
                    Text("Reading Codex usage…").font(.callout)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func updated(_ state: UsageState, now: Date) -> some View {
        Text(refreshDescription(state, now: now))
            .font(.caption.weight(.medium))
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(.quaternary, in: .capsule)
            .help(state.snapshot?.fetchedAt.formatted(date: .abbreviated, time: .standard) ?? "Not refreshed")
    }

    private func refreshDescription(_ state: UsageState, now: Date) -> String {
        guard let snapshot = state.snapshot else { return "Not refreshed" }
        if now.timeIntervalSince(snapshot.fetchedAt) < 60 { return "Updated just now" }
        let age = snapshot.fetchedAt.formatted(.relative(presentation: .numeric, unitsStyle: .abbreviated))
        return "Updated \(age)"
    }

    private func usage(_ snapshot: UsageSnapshot, now: Date) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(snapshot.buckets) { bucket in
                VStack(alignment: .leading, spacing: 12) {
                    if snapshot.buckets.count > 1 || bucket.id != "codex" {
                        Text(bucket.title)
                            .font(.subheadline.weight(.semibold))
                    }

                    if let primary = bucket.limits.primary {
                        UsageRow(window: primary, primary: true, now: now)
                    }

                    if let secondary = bucket.limits.secondary {
                        UsageRow(window: secondary, primary: false, now: now)
                    }

                    if bucket.limits.primary == nil && bucket.limits.secondary == nil {
                        Text("Usage limits aren't available for this account.")
                            .font(.callout)
                            .foregroundStyle(.primary)
                    }
                }
            }
        }
    }
}

private struct UsageRow: View {
    let window: UsageWindow
    let primary: Bool
    let now: Date

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack {
                Text(window.title(primary: primary))
                Spacer()
                Text("\(window.usedPercent.formatted(.number.precision(.fractionLength(0...1))))% used")
                    .monospacedDigit()
            }
            .font(.subheadline)

            ProgressView(value: window.fraction)
                .scaleEffect(x: 1, y: 1.35)
                .padding(.vertical, 2)
                .tint(.accentColor)
                .accessibilityLabel(window.title(primary: primary))
                .accessibilityValue("\(window.usedPercent.formatted()) percent used")

            Text(window.resetDescription(now: now))
                .font(.caption)
                .foregroundStyle(.primary)
        }
    }
}

private struct MenuActionStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        ActionLabel(configuration: configuration)
    }

    private struct ActionLabel: View {
        let configuration: ButtonStyleConfiguration
        @Environment(\.isEnabled) private var isEnabled
        @Environment(\.isFocused) private var isFocused
        @State private var isHovered = false

        private var isHighlighted: Bool {
            isEnabled && (isHovered || isFocused || configuration.isPressed)
        }

        var body: some View {
            configuration.label
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 6)
                .padding(.vertical, 4)
                .foregroundStyle(.primary)
                .background(
                    isHighlighted
                        ? Color.accentColor.opacity(configuration.isPressed ? 0.3 : 0.18)
                        : .clear,
                    in: .rect(cornerRadius: 6)
                )
                .contentShape(.rect)
                .opacity(isEnabled ? 1 : 0.45)
                .onHover { isHovered = $0 }
                .padding(.horizontal, -6)
        }
    }
}
