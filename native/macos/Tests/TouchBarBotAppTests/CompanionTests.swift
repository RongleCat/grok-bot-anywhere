import Combine
import Testing
@testable import TouchBarBotApp

@Test func companionSnapshotProjectsHeldSendsAndRunningBots() throws {
    let bot = Bot.fixture("bot-one", name: "Research")
    let snapshot = CompanionSnapshot(connected: true, bots: [bot],
        runtime: .init(mainAgentId: "bot-one", statuses: [.init(agentId: "bot-one", isRunning: true)]),
        inbox: [.init(botId: "bot-one", status: "unconfirmed", messageId: "message-one")])
    #expect(snapshot.bots.first?.name == "Research")
    #expect(snapshot.heldSends["bot-one"] == "message-one")
    #expect(snapshot.runningIDs.contains("bot-one"))
}

@Test @MainActor func companionDraftDoesNotOverwriteExistingBotDraft() throws {
    let store = AppStore(preview: true)
    let bot = store.bots[0]
    store.draftText = "unsent work"
    #expect(throws: (any Error).self) {
        try store.loadCompanionDraft(botID: bot.id, text: "incoming context", files: [])
    }
    #expect(store.draftText == "unsent work")
}

@Test @MainActor func changingCompanionAccountClearsDraftForSharedBot() {
    let store = AppStore(preview: true)
    let bots = store.bots
    store.applyCompanionSnapshot(.init(connected: true, bots: bots, runtime: .init(mainAgentId: nil, statuses: []), inbox: [], account: .init(id: "a")))
    store.draftText = "Account A private draft"
    store.applyCompanionSnapshot(.init(connected: true, bots: bots, runtime: .init(mainAgentId: nil, statuses: []), inbox: [], account: .init(id: "b")))
    #expect(store.draftText.isEmpty)
}

@Test @MainActor func repeatedCompanionStateDoesNotRebuildThePickerOrRepublishViews() {
    let store = AppStore(preview: true)
    let bots = [Bot.fixture("one")]
    let snapshot = CompanionSnapshot(connected: true, bots: bots, runtime: .init(mainAgentId: nil, statuses: []), inbox: [])
    store.applyCompanionSnapshot(snapshot)
    var changes = 0
    var refreshes = 0
    let observer = store.objectWillChange.sink { changes += 1 }
    defer { observer.cancel() }
    store.onSelection = { refreshes += 1 }
    for _ in 0..<100 { store.applyCompanionSnapshot(snapshot) }
    #expect(changes == 0)
    #expect(refreshes == 0)

    store.applyCompanionSnapshot(.init(connected: true, bots: bots, runtime: .init(mainAgentId: "one", statuses: [
        .init(agentId: "one", isRunning: true)
    ]), inbox: []))
    #expect(store.isExecuting("one"))
    #expect(store.mainAgentID == "one")
    #expect(refreshes == 1)
}

@Test @MainActor func clearedTouchBarDoesNotKeepAnUnloadedRasterAlive() {
    weak var previous: GrokAvatarRaster?
    do {
        let raster = GrokAvatarRaster()
        previous = raster
        raster.syncStrip([.init(id: "one", shape: "cloud", hex: "#4788C8", state: "idle")])
        raster.syncStrip([])
    }
    #expect(previous == nil)
}

@Test @MainActor func removedAndReplacedBotsReleaseDownloadedPictures() async throws {
    let store = AppStore(preview: true)
    let thumbnail = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    let bots = ["removed", "changed", "kept"].map { id in
        var bot = Bot.fixture(id)
        bot.avatar.kind = "picture"
        bot.avatar.picture = .init(url: thumbnail)
        return bot
    }
    let pictures = AvatarPictures.shared
    let runtime = CompanionSnapshot.Runtime(mainAgentId: nil, statuses: [])
    store.applyCompanionSnapshot(.init(connected: true, bots: bots, runtime: runtime, inbox: []))
    for bot in bots { await pictures.load(bot) }
    try #require(bots.allSatisfy { pictures.images[$0.id] != nil })
    store.applyCompanionSnapshot(.init(connected: true, bots: [.fixture("changed"), bots[2]], runtime: runtime, inbox: []))
    #expect(pictures.images["removed"] == nil)
    #expect(pictures.images["changed"] == nil)
    #expect(pictures.images["kept"] != nil)
    store.applyCompanionSnapshot(.init(connected: false, bots: [], runtime: runtime, inbox: []))
    #expect(pictures.images["kept"] == nil)
}
