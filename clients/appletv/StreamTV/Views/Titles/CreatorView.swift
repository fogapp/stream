import SwiftUI

/// Someone's videos, from every channel they're on (PROPOSAL §5.6): who
/// they are, then what there is, newest first, narrowed by what it is.
struct CreatorView: View {
    @Environment(AppState.self) private var state
    @Environment(Toasts.self) private var toasts
    let id: String
    @State private var creator: CreatorFeed?
    @State private var videos: [Card] = []
    @State private var kind = ""
    @State private var page = 1
    @State private var more = false
    @State private var loadingMore = false
    @State private var error: String?
    @State private var muted = true

    static let per = 60

    var body: some View {
        ScrollView {
            if let creator {
                VStack(alignment: .leading, spacing: Space.rowGap) {
                    Hero(images: (creator.banner ?? creator.avatar).map { ["backdrop": $0] }, title: creator.name, height: 560, trailerMuted: $muted) {
                        if let bio = creator.bio {
                            Text(bio).textStyle(.callout, color: Palette.foreground.opacity(0.85)).lineLimit(3).frame(maxWidth: 1100, alignment: .leading)
                        }
                        Button { Task { await toggle(creator) } } label: {
                            Label(creator.followed ? "Following" : "Follow", systemImage: creator.followed ? "checkmark" : "plus")
                        }
                        .buttonStyle(creator.followed ? .secondary : .primary)
                    }
                    if creator.kinds.count > 1 { filters(creator) }
                    CardWall(cards: videos, style: .video) { Task { await loadMore() } }.padding(.horizontal, Space.margin)
                    if loadingMore { LoadingState(label: "Loading more…") }
                }
                .padding(.bottom, 80)
            } else if let error {
                ErrorState(message: error) { Task { await load() } }.padding(.top, 200)
            } else {
                LoadingState().padding(.top, 200)
            }
        }
        .ignoresSafeArea()
        .task { await load() }
    }

    private func filters(_ creator: CreatorFeed) -> some View {
        HStack(spacing: 24) {
            ForEach([(key: "", label: "Everything")] + creator.kinds, id: \.key) { each in
                Button(each.label) { Task { await narrow(to: each.key) } }
                    .buttonStyle(kind == each.key ? .primary : .secondary)
                    .accessibilityAddTraits(kind == each.key ? .isSelected : [])
            }
        }
        .padding(.horizontal, Space.margin)
        .focusSection()
    }

    private func toggle(_ creator: CreatorFeed) async {
        do {
            if creator.followed {
                try await state.api.delete("api/v1/creator_feeds/\(creator.id)/follow")
            } else {
                let _: Empty = try await state.api.post("api/v1/creator_feeds/\(creator.id)/follow", body: Empty())
            }
            toasts.show(creator.followed ? "Unfollowed \(creator.name)" : "Following \(creator.name)")
            await load()
        } catch {
            toasts.show("That didn't go through.", failed: true)
        }
    }

    private func narrow(to key: String) async {
        kind = key
        await load()
    }

    private func fetch(page: Int) async throws -> [Card] {
        try await state.api.get("api/v1/creator_feeds/\(id)/videos", query: ["role": kind, "page": String(page), "per": String(Self.per)])
    }

    private func load() async {
        let wanted = kind
        do {
            async let detail: CreatorFeed = state.api.get("api/v1/creator_feeds/\(id)")
            async let first = fetch(page: 1)
            let (loaded, cards) = try await (detail, first)
            // Another kind was picked while this one loaded.
            guard wanted == kind else { return }
            creator = loaded
            videos = cards
            page = 1
            more = cards.count == Self.per
            error = nil
        } catch is CancellationError {
        } catch {
            state.handle(error)
            if creator == nil { self.error = error.localizedDescription }
        }
    }

    private func loadMore() async {
        guard more, !loadingMore else { return }
        let wanted = kind
        loadingMore = true
        defer { loadingMore = false }
        do {
            let next = try await fetch(page: page + 1)
            guard wanted == kind else { return }
            let seen = Set(videos.map(\.id))
            videos += next.filter { !seen.contains($0.id) }
            page += 1
            more = next.count == Self.per
        } catch {
            state.handle(error)
        }
    }
}
