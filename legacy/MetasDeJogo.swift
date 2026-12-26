// Metas de Jogo • Aplicativo independente para macOS
// Compilar com swiftc -O main.swift -o Metas
import Cocoa
import Darwin
import ImageIO
import SwiftUI

let fm = FileManager.default
let root = fm.homeDirectoryForCurrentUser.appendingPathComponent(
  "Library/Application Support/Steam")
let library = root.appendingPathComponent(
  "Steam.AppBundle/Steam/Contents/MacOS/Frameworks/Steam Helper.app/Contents/MacOS/libsteam_api.dylib"
)
typealias ID = UInt32
let args = CommandLine.arguments
let testing = args.contains("--test") || args.contains("--preview")
let accountIDs =
  ((try? fm.contentsOfDirectory(atPath: root.appendingPathComponent("userdata").path)) ?? [])
  .compactMap { ID($0) }.filter { fm.fileExists(atPath: config($0).path) }
func config(_ id: ID) -> URL {
  root.appendingPathComponent("userdata/\(id)/config/localconfig.vdf")
}
func times(_ user: ID) -> [ID: Int] {
  guard let source = try? String(contentsOf: config(user), encoding: .utf8) else { return [:] }
  var result = [ID: Int]()
  var path = [String]()
  var pending = ""
  for line in source.split(whereSeparator: \.isNewline) {
    let row = line.trimmingCharacters(in: .whitespaces)
    if row == "{" {
      path.append(pending)
      pending = ""
      continue
    }
    if row == "}" {
      if !path.isEmpty { path.removeLast() }
      continue
    }
    let parts = row.split(separator: "\"", omittingEmptySubsequences: false)
    guard parts.count >= 3 else { continue }
    pending = String(parts[1])
    guard pending == "Playtime", parts.count >= 5, path.count >= 2,
      path[path.count - 2].lowercased() == "apps", let id = ID(path[path.count - 1]),
      let min = Int(parts[3]), min >= 0, min < 100_000_000
    else { continue }
    result[id] = min * 60
  }
  return result
}
func normalize(_ s: String) -> String {
  s.folding(
    options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive],
    locale: Locale(identifier: "pt_BR")
  ).components(separatedBy: CharacterSet.alphanumerics.inverted).joined()
}
struct Game: Identifiable {
  let id: ID
  let name: String
  let search: String
  init(_ id: ID, _ name: String) {
    self.id = id
    self.name = name.trimmingCharacters(in: .whitespacesAndNewlines)
    search = normalize(name)
  }
  func matches(_ q: String) -> Bool { q.isEmpty || search.contains(q) || String(id) == q }
}
// Lê as tabelas do appinfo em blocos. Nomes das chaves variam entre os arquivos.
func catalog() -> [Game] {
  let base = root.appendingPathComponent("appcache/appinfo")
  var games = [ID: Game]()
  for file in (try? fm.contentsOfDirectory(at: base, includingPropertiesForKeys: nil)) ?? []
  where file.pathExtension == "vdf" {
    guard let data = try? Data(contentsOf: file), data.count >= 44 else { continue }
    let b = Array(data)
    func num(_ p: Int) -> Int {
      Int(b[p]) | Int(b[p + 1]) << 8 | Int(b[p + 2]) << 16 | Int(b[p + 3]) << 24
    }
    let h = num(20)
    let width = num(28)
    let start = 44 + h + width
    guard num(0) == 0x0756_442a, h % 80 == 0, start + num(32) == b.count else { continue }
    let keys = b[44 + h..<start].split(separator: 0, omittingEmptySubsequences: false).map {
      String(decoding: $0, as: UTF8.self)
    }
    for entry in stride(from: 44, to: 44 + h, by: 80) {
      let id = ID(num(entry))
      let off = start + num(entry + 4)
      let end = off + num(entry + 8)
      guard end <= b.count, off + 20 < end else { continue }
      var p = off + 20
      var stack = [String]()
      var name = ""
      var type = ""
      fields: while p < end {
        let code = b[p]
        p += 1
        if code == 8 {
          if stack.count < 3 { break }
          stack.removeLast()
          continue
        }
        guard p + 4 <= end, num(p) < keys.count else { break }
        let key = keys[num(p)]
        p += 4
        switch code {
        case 0: stack.append(key)
        case 1:
          guard let endStr = b[p..<end].firstIndex(of: 0) else { break fields }
          if stack.count == 2 && stack.last == "common" {
            if key == "name" { name = String(decoding: b[p..<endStr], as: UTF8.self) }
            if key == "type" { type = String(decoding: b[p..<endStr], as: UTF8.self).lowercased() }
            if !name.isEmpty && !type.isEmpty { break fields }
          }
          p = endStr + 1
        case 2, 3, 4, 6: p += 4
        case 7, 10: p += 8
        default: break fields
        }
      }
      if type == "game" && !name.isEmpty { games[id] = Game(id, name) }
    }
  }
  return games.values.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
}
func short(_ seconds: Int) -> String {
  let total = max(seconds, 0) / 60
  return total % 60 == 0 ? "\(total/60) h" : "\(total/60) h \(total%60) min"
}
func duration(_ v: Int) -> String {
  String(format: "%02d:%02d:%02d", v / 3600, v / 60 % 60, v % 60)
}
func target(_ raw: String) -> Int? {
  let text = raw.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(
    of: ",", with: ".")
  guard text.range(of: #"^[0-9]{1,6}(\.[0-9]{1,3})?$"#, options: .regularExpression) != nil,
    let h = Double(text), h > 0
  else { return nil }
  return Int((h * 3600).rounded())
}
struct Problem: Error {
  let msg: String
  init(_ msg: String) { self.msg = msg }
}
typealias Pointer = UnsafeMutableRawPointer
typealias Access = @convention(c) () -> Pointer?
typealias GetNumber = @convention(c) (Pointer) -> UInt32
typealias GetUser = @convention(c) (Pointer) -> UInt64
typealias Check = @convention(c) (Pointer) -> Bool
typealias Owns = @convention(c) (Pointer, UInt32) -> Bool
typealias Action = @convention(c) () -> Void
typealias InitFlat = @convention(c) (UnsafeMutablePointer<CChar>?) -> Int32
final class Session {
  let lib: Pointer
  var shutdown: Action?, poll: Action?, online: Check?, user: Pointer?
  var active = false
  let appID: ID
  init(_ id: ID) throws {
    self.appID = id
    let dir = URL(fileURLWithPath: fm.currentDirectoryPath)
    guard
      (try? String(contentsOf: dir.appendingPathComponent("steam_appid.txt"), encoding: .utf8))
        == String(id),
      let h = dlopen(library.path, RTLD_NOW | RTLD_LOCAL)
    else { throw Problem("Não consegui carregar a biblioteca da Steam.") }
    lib = h
  }
  func read<T>(_ name: String) throws -> T {
    guard let p = dlsym(lib, "SteamAPI_" + name) else {
      throw Problem("Versão incompatível da Steam. Verifique a atualização do cliente.")
    }
    return unsafeBitCast(p, to: T.self)
  }
  func start(_ account: UInt32) throws {
    let initialize: InitFlat = try read("InitFlat")
    let close: Action = try read("Shutdown")
    let callbacks: Action = try read("RunCallbacks")
    let getUser: Access = try read("SteamUser_v024")
    let getApps: Access = try read("SteamApps_v009")
    let getUtils: Access = try read("SteamUtils_v011")
    let logged: Check = try read("ISteamUser_BLoggedOn")
    let owner: Owns = try read("ISteamApps_BIsSubscribedApp")
    let uid: GetUser = try read("ISteamUser_GetSteamID")
    let game: GetNumber = try read("ISteamUtils_GetAppID")
    if testing { return }
    var error = [CChar](repeating: 0, count: 1024)
    guard initialize(&error) == 0 else {
      throw Problem("A Steam recusou a conexão. Confira se está conectada e tente de novo.")
    }
    shutdown = close
    active = true
    guard let u = getUser(), let apps = getApps(), let utils = getUtils(),
      game(utils) == appID, UInt32(truncatingIfNeeded: uid(u)) == account, logged(u),
      owner(apps, appID)
    else {
      stop()
      throw Problem("Confira o login, a conexão e a licença do jogo.")
    }
    poll = callbacks
    online = logged
    user = u
  }
  func connected() -> Bool {
    guard active, let u = user else { return false }
    poll?()
    return online?(u) == true
  }
  func stop() {
    if active {
      active = false
      shutdown?()
    }
  }
  deinit { stop() }
}

// Cache local do Steam. As operações abaixo só leem arquivos da biblioteca.
struct Award: Identifiable, Codable {
  var id: String, title: String, detail: String, icon: String
  var earned: Bool, protected: Bool, hidden: Bool
}
struct AwardReply: Codable {
  var rows: [Award] = []
  var message: String = ""
  var confirmed = false
}
private final class KVNode {
  var text = "", children = [String: KVNode]()
  subscript(_ key: String) -> KVNode? { children[key.lowercased()] }
  func value(_ key: String) -> String { self[key]?.text ?? "" }
  func localized(_ key: String) -> String {
    guard let node = self[key] else { return "" }
    for text in [
      node.value("brazilian"), node.value("portuguese"), node.value("english"), node.text,
    ] where !text.isEmpty { return text }
    return ""
  }
}
private struct SteamFile {
  let b: [UInt8]
  var i = 0
  mutating func str() throws -> String {
    guard i < b.count, let e = b[i...].firstIndex(of: 0) else { throw Problem("Texto incompleto") }
    defer { i = e + 1 }
    return String(decoding: b[i..<e], as: UTF8.self)
  }
  mutating func read(_ depth: Int = 0) throws -> KVNode {
    guard depth < 32 else { throw Problem("Arquivo inválido") }
    let n = KVNode()
    while i < b.count {
      let t = b[i]
      i += 1
      if t == 8 { return n }
      let k = try str().lowercased()
      if t == 0 {
        n.children[k] = try read(depth + 1)
        continue
      }
      let item = KVNode()
      if t == 1 {
        item.text = try str()
      } else {
        guard [2, 3, 4, 6, 7, 10].contains(t) else { throw Problem("Formato desconhecido") }
        let count = (t == 7 || t == 10) ? 8 : 4
        guard i + count <= b.count else { throw Problem("Arquivo incompleto") }
        var value: UInt64 = 0
        for j in 0..<count { value |= UInt64(b[i + j]) << (8 * j) }
        item.text = String(value)
        i += count
      }
      n.children[k] = item
    }
    if depth > 0 { throw Problem("Arquivo incompleto") }
    return n
  }
  static func load(_ name: String) -> KVNode? {
    let url = root.appendingPathComponent("appcache/stats/" + name + ".bin")
    guard let d = try? Data(contentsOf: url), d.count < 48_000_000 else { return nil }
    var parser = SteamFile(b: Array(d))
    return try? parser.read()
  }
}
func localAwards(_ app: ID, _ account: ID) -> [Award]? {
  guard let schema = SteamFile.load("UserGameStatsSchema_\(app)")?[String(app)]?["stats"] else {
    return nil
  }
  let state = SteamFile.load("UserGameStats_\(account)_\(app)")?["cache"]
  var rows = [Award]()
  var seen = Set<String>()
  for group in schema.children.keys.sorted(by: { (Int($0) ?? 0) < (Int($1) ?? 0) }) {
    guard let stats = schema[group], let bits = stats["bits"] else { continue }
    let value = UInt32(state?[group]?.value("data") ?? "0") ?? 0
    for bit in bits.children.keys.sorted(by: { (Int($0) ?? 0) < (Int($1) ?? 0) }) {
      guard let field = bits[bit], let index = Int(bit), (0..<32).contains(index) else { continue }
      let id = field.value("name")
      guard !id.isEmpty && seen.insert(id).inserted else { continue }
      let display = field["display"]
      let title = display?.localized("name") ?? ""
      let protected = [stats, field].contains { node in
        !["", "0"].contains(node.value("permission"))
      }
      rows.append(
        Award(
          id: id, title: title.isEmpty ? id : title, detail: display?.localized("desc") ?? "",
          icon: display?.value("icon") ?? "", earned: (value & (UInt32(1) << index)) != 0,
          protected: protected, hidden: display?.value("hidden") == "1"))
    }
  }
  return rows
}
func hasStats(_ game: ID, _ account: ID) -> Bool {
  fm.fileExists(
    atPath: root.appendingPathComponent("appcache/stats/UserGameStats_\(account)_\(game).bin").path)
}
func eligible(_ rows: [Award], _ selection: Set<String>) -> [Award] {
  rows.filter { selection.contains($0.id) && !$0.earned && !$0.protected }
}
typealias EntryName = @convention(c) (Pointer, UInt32) -> UnsafePointer<CChar>?
typealias Attribute =
  @convention(c) (Pointer, UnsafePointer<CChar>, UnsafePointer<CChar>) -> UnsafePointer<CChar>?
typealias ReadAward =
  @convention(c) (Pointer, UnsafePointer<CChar>, UnsafeMutablePointer<Bool>) -> Bool
typealias AddAward = @convention(c) (Pointer, UnsafePointer<CChar>) -> Bool
typealias PipeID = @convention(c) () -> Int32
typealias RunFrame = @convention(c) (Int32) -> Void
typealias Receive = @convention(c) (Int32, Pointer) -> Bool
struct SteamAwards {
  let api: Session
  let access: Access, count: GetNumber, name: EntryName, attr: Attribute, read: ReadAward,
    set: AddAward, store: Check
  let begin: Action, pipeID: PipeID, frame: RunFrame, receive: Receive, release: RunFrame
  init(_ s: Session) throws {
    api = s
    access = try s.read("SteamUserStats_v013")
    count = try s.read("ISteamUserStats_GetNumAchievements")
    name = try s.read("ISteamUserStats_GetAchievementName")
    attr = try s.read("ISteamUserStats_GetAchievementDisplayAttribute")
    read = try s.read("ISteamUserStats_GetAchievement")
    set = try s.read("ISteamUserStats_SetAchievement")
    store = try s.read("ISteamUserStats_StoreStats")
    begin = try s.read("ManualDispatch_Init")
    pipeID = try s.read("GetHSteamPipe")
    frame = try s.read("ManualDispatch_RunFrame")
    receive = try s.read("ManualDispatch_GetNextCallback")
    release = try s.read("ManualDispatch_FreeLastCallback")
  }
  // ISteamUserStats::UserStatsStored_t. Confere o AppID e o resultado do servidor.
  func dispatch(_ pipe: Int32) -> Int32? {
    frame(pipe)
    let msg = Pointer.allocate(byteCount: 32, alignment: 8)
    defer { msg.deallocate() }
    var answer: Int32?
    while receive(pipe, msg) {
      defer { release(pipe) }
      guard msg.load(fromByteOffset: 4, as: Int32.self) == 1102,
        msg.load(fromByteOffset: 16, as: Int32.self) >= 12,
        let payload = msg.load(fromByteOffset: 8, as: Pointer?.self),
        payload.loadUnaligned(as: UInt64.self) == UInt64(api.appID)
      else { continue }
      answer = payload.loadUnaligned(fromByteOffset: 8, as: Int32.self)
    }
    return answer
  }
  func list(_ stats: Pointer, _ account: ID) throws -> [Award] {
    let n = count(stats)
    guard n < 100000 else { throw Problem("Lista fora do formato esperado.") }
    let local = Dictionary(
      uniqueKeysWithValues: (localAwards(api.appID, account) ?? []).map { ($0.id, $0) })
    var result = [Award]()
    var seen = Set<String>()
    for j in 0..<n {
      guard let key = name(stats, j) else { throw Problem("A Steam ainda não carregou os dados.") }
      let id = String(cString: key)
      var has = false
      guard !id.isEmpty, seen.insert(id).inserted, id.withCString({ read(stats, $0, &has) }) else {
        throw Problem("Não consegui verificar todas as conquistas. Atualize novamente.")
      }
      func field(_ name: String) -> String {
        id.withCString { k in
          name.withCString { p in attr(stats, k, p).map { String(cString: $0) } ?? "" }
        }
      }
      var row =
        local[id]
        ?? Award(
          id: id, title: field("name"), detail: field("desc"), icon: "", earned: has,
          protected: false, hidden: field("hidden") == "1")
      if row.title.isEmpty { row.title = id }
      row.earned = has
      result.append(row)
    }
    return result
  }
  func execute(_ account: ID, _ ids: Set<String>) throws -> AwardReply {
    begin()
    let pipe = pipeID()
    guard pipe != 0, let stats = access() else { throw Problem("Steam indisponível.") }
    for _ in 0..<60 {
      _ = dispatch(pipe)
      if count(stats) > 0, let key = name(stats, 0) {
        var done = false
        if read(stats, key, &done) { break }
      }
      Thread.sleep(forTimeInterval: 0.1)
    }
    let rows = try list(stats, account)
    if ids.isEmpty {
      return AwardReply(
        rows: rows,
        message: rows.isEmpty
          ? "A Steam não retornou conquistas para este jogo." : "Lista atualizada pela Steam.")
    }
    let chosen = eligible(rows, ids)
    guard chosen.count == ids.count else {
      return AwardReply(
        rows: rows, message: "A lista mudou ou há itens indisponíveis. Confira a seleção novamente."
      )
    }
    guard let u = api.user, api.online?(u) == true else {
      throw Problem("Conexão interrompida antes do envio.")
    }
    _ = dispatch(pipe)
    let accepted = chosen.filter { row in row.id.withCString { set(stats, $0) } }
    guard !accepted.isEmpty else {
      return AwardReply(rows: rows, message: "A Steam recusou as conquistas selecionadas.")
    }
    guard store(stats) else {
      throw Problem("A Steam não confirmou o envio. Atualize a lista antes de tentar de novo.")
    }
    for _ in 0..<200 {
      if let code = dispatch(pipe) {
        guard code == 1 else {
          throw Problem(
            "A Steam retornou o código \(code). Atualize a lista para verificar o resultado.")
        }
        let final = try list(stats, account)
        let added = final.filter { ids.contains($0.id) && $0.earned }.count
        return AwardReply(
          rows: final,
          message: "A Steam confirmou \(added) de \(ids.count) conquistas selecionadas.",
          confirmed: added == ids.count)
      }
      Thread.sleep(forTimeInterval: 0.1)
    }
    throw Problem("Sem confirmação da Steam. Consulte a lista antes de repetir o envio.")
  }
}
func awardHelper() -> Int32 {
  guard args.count == 5, let app = ID(args[2]), let account = ID(args[3]),
    let parent = Int32(args[4]), parent == getppid(), accountIDs == [account]
  else { return 3 }
  let reply: AwardReply
  do {
    let ids = try JSONDecoder().decode(
      Set<String>.self, from: Data(contentsOf: URL(fileURLWithPath: "selecao.json")))
    let session = try Session(app)
    let awards = try SteamAwards(session)
    try session.start(account)
    defer { session.stop() }
    reply = try awards.execute(account, ids)
  } catch {
    reply = AwardReply(message: (error as? Problem)?.msg ?? "Falha na comunicação com a Steam.")
  }
  do {
    try JSONEncoder().encode(reply).write(
      to: URL(fileURLWithPath: "resultado.json"), options: .atomic)
    return 0
  } catch { return 4 }
}
if args.count > 1 && args[1] == "--conquistas" { exit(awardHelper()) }

// Um processo por sessão. Encerra ao perder o processo principal ou atingir a meta.
func worker() -> Int32 {
  guard args.count == 6, let id = ID(args[2]), let user = ID(args[3]), let seconds = Int(args[4]),
    seconds > 0, let parent = Int32(args[5]), getppid() == parent
  else { return 10 }
  let trial = args[1] == "--trial"
  var api: Session?
  do {
    if !trial {
      let s = try Session(id)
      try s.start(user)
      api = s
    }
  } catch {
    try? ((error as? Problem)?.msg ?? "Falha ao iniciar.").write(
      toFile: "erro", atomically: true, encoding: .utf8)
    return 11
  }
  defer { api?.stop() }
  let since = ProcessInfo.processInfo.systemUptime
  try? String(since).write(toFile: "inicio", atomically: true, encoding: .utf8)
  while getppid() == parent {
    if fm.fileExists(atPath: "parar") { return 2 }
    if let s = api, !s.connected() { return 12 }
    let left = Double(seconds) - (ProcessInfo.processInfo.systemUptime - since)
    if left <= 0 { return 0 }
    Thread.sleep(forTimeInterval: min(left, 0.5))
  }
  return 3
}
if args.count > 1 && ["--worker", "--trial"].contains(args[1]) { exit(worker()) }
final class Run {
  let process = Process(), folder: URL, base: Int, goal: Int
  let launched = ProcessInfo.processInfo.systemUptime
  var since: Double?, stopRequested = false
  init(_ id: ID, _ user: ID, _ base: Int, _ goal: Int, trial: Bool = false) throws {
    self.base = base
    self.goal = goal
    folder = fm.temporaryDirectory.appendingPathComponent("Metas-" + UUID().uuidString)
    try fm.createDirectory(
      at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    do {
      try String(id).write(
        to: folder.appendingPathComponent("steam_appid.txt"), atomically: true, encoding: .utf8)
      process.executableURL = Bundle.main.executableURL
      process.arguments = [
        trial ? "--trial" : "--worker", String(id), String(user), String(goal - base),
        String(getpid()),
      ]
      process.currentDirectoryURL = folder
      process.standardOutput = FileHandle.nullDevice
      process.standardError = FileHandle.nullDevice
      try process.run()
    } catch {
      try? fm.removeItem(at: folder)
      throw error
    }
  }
  func read(_ key: String) -> String? {
    try? String(contentsOf: folder.appendingPathComponent(key), encoding: .utf8)
  }
  func estimate() -> Int {
    if since == nil { since = Double(read("inicio") ?? "") }
    guard let start = since else { return base }
    return min(goal, base + max(0, Int(ProcessInfo.processInfo.systemUptime - start)))
  }
  func stop() {
    if stopRequested { return }
    stopRequested = true
    try? Data().write(to: folder.appendingPathComponent("parar"))
    let p = process
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { if p.isRunning { p.terminate() } }
  }
  deinit { try? fm.removeItem(at: folder) }
}
if args.contains("--test") {
  let list = catalog()
  let account = accountIDs.first ?? 0
  let values = times(account)
  let souls = list.filter { $0.matches(normalize("dArK sôuls")) }
  precondition(souls.contains { $0.id == 570940 } && souls.count >= 3)
  precondition(
    target("1,5") == 5400 && target("0") == nil && target("-1") == nil && target("abc") == nil)
  precondition((values[570940] ?? 0) > 0 && list.count > 100)
  let first = try Run(570940, account, 0, 2, trial: true)
  let second = try Run(335300, account, 0, 9, trial: true)
  let old = fm.currentDirectoryPath
  _ = fm.changeCurrentDirectoryPath(first.folder.path)
  let api = try Session(570940)
  try api.start(account)
  _ = try SteamAwards(api)
  for id: ID in [570940, 335300, 374320] {
    let rows = localAwards(id, account) ?? []
    print(
      id, rows.count, "obtidas", rows.filter { $0.earned }.count, "restritas",
      rows.filter { $0.protected }.count, rows.first?.title ?? "-")
    let allowed = eligible(rows, Set(rows.map { $0.id }))
    precondition(allowed.allSatisfy { !$0.earned && !$0.protected })
  }
  _ = fm.changeCurrentDirectoryPath(old)
  first.process.waitUntilExit()
  precondition(
    first.process.terminationStatus == 0 && first.estimate() == 2 && second.process.isRunning)
  second.stop()
  second.process.waitUntilExit()
  precondition(second.process.terminationStatus == 2)
  print(list.count, "jogos,", values.count, "tempos,", souls.count, "resultados para Dark Souls")
  print("OK: busca, biblioteca, metas, funções da biblioteca Steam e duas sessões simuladas.")
  try? fm.removeItem(at: first.folder)
  try? fm.removeItem(at: second.folder)
  exit(0)
}

struct Plan: Codable {
  var goals = [ID: String]()
  var selected = [ID]()
  var recorded = [ID: Int]()
}
final class Model: ObservableObject {
  let user: ID
  var storage: String { "plan_\(user)" }
  var plan = Plan()
  var games = [Game](), byID = [ID: Game](), saved = [ID: Int]()
  var active = [ID: Run](), messages = [ID: String](), total = [ID: Int]()
  var lordran = false, steam = false
  var timer: Timer?, ticks = 0
  @Published var query = ""
  @Published var sort = 0
  @Published var visible = [Game]()
  @Published var revision = 0
  @Published var error = ""
  var selected: [Game] { plan.selected.compactMap { byID[$0] } }
  var ready: [Game] { selected.filter { canStart($0.id) } }
  init() {
    user = accountIDs.count == 1 ? accountIDs[0] : 0
    if !testing, let data = UserDefaults.standard.data(forKey: storage),
      let p = try? JSONDecoder().decode(Plan.self, from: data)
    {
      plan = p
    }
    reload()
    if testing && !args.contains("--empty") {
      query = "dark souls"
      filter()
      for g in visible.prefix(2) {
        toggle(g.id)
        edit(g.id, "70")
      }
    }
    timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.tick()
    }
  }
  func persist() {
    guard !testing else { return }
    UserDefaults.standard.set(try? JSONEncoder().encode(plan), forKey: storage)
  }
  func clients() {
    let apps = NSWorkspace.shared.runningApplications
    lordran = apps.contains { $0.bundleIdentifier == "local.lordran.tempo" }
    steam = apps.contains { $0.executableURL?.lastPathComponent == "steam_osx" }
  }
  func reload() {
    clients()
    games = catalog()
    byID = Dictionary(uniqueKeysWithValues: games.map { ($0.id, $0) })
    saved = times(user)
    total = saved
    for (id, seconds) in plan.recorded { total[id] = max(seconds, total[id] ?? 0) }
    for (id, run) in active { total[id] = max(run.estimate(), total[id] ?? 0) }
    if user == 0 {
      error = "Não foi possível identificar uma única conta Steam neste Mac."
    } else if games.isEmpty || saved.isEmpty {
      error = "Não consegui ler a biblioteca. Conecte a Steam e atualize a lista."
    } else {
      error = ""
    }
    filter()
  }
  func filter() {
    let term = normalize(query)
    var rows = games.filter { $0.matches(term) }
    if sort == 1 {
      rows.sort { (saved[$0.id] ?? 0) > (saved[$1.id] ?? 0) }
    }
    visible = rows
  }
  func time(_ id: ID) -> Int { total[id] ?? 0 }
  func goal(_ id: ID) -> Int? { target(plan.goals[id] ?? "") }
  func locked(_ id: ID) -> Bool { lordran && id == 570940 }
  func canStart(_ id: ID) -> Bool {
    active[id] == nil && !locked(id) && (goal(id) ?? 0) > time(id) && byID[id] != nil && user != 0
      && !saved.isEmpty
  }
  func toggle(_ id: ID) {
    guard active[id] == nil && !locked(id) else { return }
    if plan.selected.contains(id) {
      plan.selected.removeAll { $0 == id }
    } else {
      plan.selected.insert(id, at: 0)
    }
    messages[id] = nil
    persist()
    revision += 1
  }
  func edit(_ id: ID, _ text: String) {
    guard active[id] == nil else { return }
    plan.goals[id] = text
    messages[id] = nil
    persist()
    revision += 1
  }
  func start(_ items: [Game]) {
    guard !testing else { return }
    clients()
    guard steam else {
      error = "Abra a Steam e entre na sua conta antes de iniciar."
      return
    }
    guard user != 0, !saved.isEmpty else { return }
    error = ""
    let latest = times(user)
    guard !latest.isEmpty else {
      error = "Aguarde a sincronização da Steam e tente de novo."
      return
    }
    saved = latest
    for g in items where plan.selected.contains(g.id) {
      let id = g.id
      total[id] = max(time(id), saved[id] ?? 0)
      guard canStart(id), let goal = goal(id) else { continue }
      if active.count + (lordran ? 1 : 0) >= 32 {
        error = "Limite de 32 sessões. Inicie as restantes quando houver espaço."
        break
      }
      do {
        messages[id] = nil
        active[id] = try Run(id, user, time(id), goal)
      } catch { messages[id] = "Não consegui iniciar o processo." }
    }
    revision += 1
  }
  func sync(_ id: ID) {
    guard active[id] == nil, let actual = times(user)[id] else { return }
    saved[id] = actual
    total[id] = actual
    plan.recorded[id] = nil
    messages[id] = nil
    persist()
    revision += 1
  }
  func pause(_ id: ID) {
    active[id]?.stop()
    revision += 1
  }
  func pauseAll() { for id in active.keys { pause(id) } }
  func tick() {
    ticks += 1
    let oldSteam = steam
    let oldLordran = lordran
    if ticks % 3 == 0 { clients() }
    var changed = oldSteam != steam || oldLordran != lordran || !active.isEmpty
    if ticks % 15 == 0 || oldLordran != lordran {
      let updated = times(user)
      if !updated.isEmpty && updated != saved {
        saved = updated
        for (i, v) in saved { total[i] = max(time(i), v) }
        changed = true
        if sort == 1 { filter() }
      }
    }
    var done = [ID]()
    for (id, r) in active {
      total[id] = max(r.estimate(), time(id))
      if r.since != nil { plan.recorded[id] = time(id) }
      if !r.process.isRunning {
        let status = r.process.terminationStatus
        if status == 0 {
          total[id] = max(time(id), r.goal)
          plan.recorded[id] = time(id)
          messages[id] = "Sessão concluída pela estimativa."
        } else if let e = r.read("erro") {
          messages[id] = e
        } else if !r.stopRequested {
          messages[id] = status == 12 ? "A conexão com a Steam caiu." : "Sessão interrompida."
        }
        done.append(id)
      } else if time(id) >= r.goal || !steam || locked(id) {
        r.stop()
      } else if r.since == nil && ProcessInfo.processInfo.systemUptime - r.launched > 35 {
        messages[id] = "A Steam não respondeu."
        r.stop()
      }
    }
    for id in done { active[id] = nil }
    if !done.isEmpty || (!active.isEmpty && ticks % 10 == 0) { persist() }
    if changed { revision += 1 }
  }
  func quit() {
    timer?.invalidate()
    for (id, r) in active {
      plan.recorded[id] = max(time(id), r.estimate())
      r.stop()
    }
    persist()
    let limit = Date().addingTimeInterval(1.2)
    while active.values.contains(where: { $0.process.isRunning }) && Date() < limit {
      Thread.sleep(forTimeInterval: 0.05)
    }
    for r in active.values where r.process.isRunning { r.process.terminate() }
  }
}
let mint = Color(red: 0.38, green: 0.88, blue: 0.78)
let dark = Color(red: 0.063, green: 0.077, blue: 0.10)
let panel = Color(red: 0.09, green: 0.108, blue: 0.136)
let muted = Color(red: 0.65, green: 0.7, blue: 0.77)
let lineColor = Color.white.opacity(0.09)
let covers = NSCache<NSNumber, NSImage>()
func art(_ id: ID) -> NSImage? {
  let key = NSNumber(value: id)
  if let image = covers.object(forKey: key) { return image }
  for file in ["library_600x900.jpg", "header.jpg"] {
    let url = root.appendingPathComponent("appcache/librarycache/\(id)/\(file)")
    guard fm.fileExists(atPath: url.path), let src = CGImageSourceCreateWithURL(url as CFURL, nil)
    else { continue }
    let opts =
      [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceThumbnailMaxPixelSize: 128,
      ] as CFDictionary
    if let thumb = CGImageSourceCreateThumbnailAtIndex(src, 0, opts) {
      let image = NSImage(cgImage: thumb, size: .zero)
      covers.setObject(image, forKey: key)
      return image
    }
  }
  return nil
}
struct Art: View {
  let game: Game
  var body: some View {
    ZStack {
      if let img = art(game.id) {
        Image(nsImage: img).resizable().scaledToFill()
      } else {
        Color.white.opacity(0.06)
        Image(systemName: "gamecontroller").foregroundStyle(muted)
      }
    }.frame(width: 36, height: 50).clipShape(RoundedRectangle(cornerRadius: 5))
  }
}
struct LibraryRow: View {
  let game: Game
  @ObservedObject var m: Model
  var body: some View {
    let id = game.id
    let chosen = m.plan.selected.contains(id)
    let busy = m.active[id] != nil
    let locked = m.locked(id)
    Button {
      m.toggle(id)
    } label: {
      HStack(spacing: 13) {
        Image(systemName: locked ? "lock.fill" : (chosen ? "checkmark.circle.fill" : "circle"))
          .font(.system(size: 18)).foregroundColor(chosen || locked ? mint : muted.opacity(0.58))
          .frame(width: 21)
        Art(game: game)
        VStack(alignment: .leading, spacing: 5) {
          Text(game.name).font(.system(size: 14, weight: .medium)).lineLimit(2)
            .multilineTextAlignment(.leading)
          if locked {
            Text("Ativo no Tempo de Lordran").font(.caption).foregroundColor(mint)
          } else if busy {
            Text("Em sessão").font(.caption).foregroundColor(mint)
          }
        }
        Spacer(minLength: 6)
        Text(short(m.saved[id] ?? 0)).font(.system(size: 12).monospacedDigit()).foregroundColor(
          muted)
      }.padding(.horizontal, 10).frame(height: 66).background(
        chosen ? mint.opacity(0.085) : .clear, in: RoundedRectangle(cornerRadius: 9)
      ).contentShape(Rectangle())
    }.buttonStyle(.plain).disabled(locked || busy).help(game.name + " • AppID " + String(id))
  }
}
struct GoalRow: View {
  let game: Game
  @ObservedObject var m: Model
  var body: some View {
    let id = game.id
    let running = m.active[id]
    let t = m.time(id)
    let g = m.goal(id)
    let left = max(0, (g ?? 0) - t)
    let value = Binding<String>(get: { m.plan.goals[id] ?? "" }, set: { m.edit(id, $0) })
    VStack(alignment: .leading, spacing: 11) {
      HStack(alignment: .top, spacing: 10) {
        VStack(alignment: .leading, spacing: 4) {
          Text(game.name).font(.system(size: 14, weight: .semibold)).lineLimit(2)
          Text("Steam  " + short(m.saved[id] ?? 0)).font(.caption).foregroundColor(muted)
        }
        Spacer()
        if running == nil {
          Button {
            m.toggle(id)
          } label: {
            Image(systemName: "xmark").padding(4).foregroundColor(muted)
          }.buttonStyle(.plain).help("Remover da seleção")
        }
      }
      HStack(spacing: 6) {
        Text("Meta total").foregroundColor(muted)
        TextField("Horas", text: value).multilineTextAlignment(.trailing).textFieldStyle(
          .roundedBorder
        ).frame(width: 78).disabled(running != nil).accessibilityLabel(
          "Meta em horas para " + game.name)
        Text("h").foregroundColor(muted)
        Spacer()
        if let r = running {
          Button(r.stopRequested ? "Parando…" : "Pausar") { m.pause(id) }.disabled(r.stopRequested)
        } else {
          Button("Iniciar") { m.start([game]) }.disabled(!m.canStart(id))
        }
      }.font(.system(size: 13))
      if let g = g {
        GeometryReader { geo in
          Capsule().fill(lineColor).overlay(alignment: .leading) {
            Capsule().fill(mint).frame(width: geo.size.width * min(1, Double(t) / Double(g)))
          }
        }.frame(height: 4)
      }
      if running == nil && t > (m.saved[id] ?? 0) && m.saved[id] != nil {
        Button("Usar o tempo registrado na Steam") { m.sync(id) }.font(.caption).buttonStyle(.link)
      }
      if m.locked(id) {
        Text("Ativo no Tempo de Lordran.").foregroundColor(mint).font(.caption)
      } else if let msg = m.messages[id] {
        Text(msg).foregroundColor(left == 0 && g != nil ? mint : .orange).font(.caption).fixedSize(
          horizontal: false, vertical: true)
      } else if g == nil {
        Text(
          value.wrappedValue.isEmpty
            ? "Defina o total de horas, por exemplo 25,5."
            : "Digite um número de horas maior que zero."
        ).font(.caption).foregroundColor(value.wrappedValue.isEmpty ? muted : .orange)
      } else if left == 0 {
        Text("Meta já alcançada").font(.caption).foregroundColor(mint)
      } else {
        HStack {
          Text(
            running == nil ? "Estimativa" : (running?.since == nil ? "Conectando…" : "Em sessão"))
          Spacer()
          Text(duration(left) + " restantes").monospacedDigit()
        }.font(.caption).foregroundColor(running == nil ? muted : mint)
      }
    }.padding(15).background(Color.white.opacity(0.045), in: RoundedRectangle(cornerRadius: 12))
  }
}
// Aba de conquistas. Consultas sem seleção nunca chamam SetAchievement ou StoreStats.
final class Trophies: ObservableObject {
  @Published var game: Game?
  @Published var rows = [Award]()
  @Published var selection = Set<String>()
  @Published var query = ""
  @Published var filter = 0
  @Published var gameQuery = ""
  @Published var reveal = false
  @Published var busy = false
  @Published var notice = ""
  @Published var trusted = false
  @Published var success = false
  @Published var review = false
  var chosen: [Award] { eligible(rows, selection) }
  var unlocked: Int { rows.filter { $0.earned }.count }
  var filtered: [Award] {
    let q = normalize(query)
    return rows.filter { a in
      if filter == 1 && a.earned { return false }
      if filter == 2 && !a.earned { return false }
      if filter == 3 && !selection.contains(a.id) { return false }
      return q.isEmpty || normalize(a.title + " " + a.detail + " " + a.id).contains(q)
    }
  }
  func choose(_ g: Game, _ account: ID) {
    guard !busy else { return }
    if game?.id == g.id { return }
    game = g
    query = ""
    filter = 0
    reveal = false
    selection.removeAll()
    rows = localAwards(g.id, account) ?? []
    trusted = hasStats(g.id, account) && !rows.isEmpty
    notice = ""
    success = false
  }
  func flip(_ a: Award) {
    guard trusted && !busy && !a.earned && !a.protected else { return }
    if selection.contains(a.id) { selection.remove(a.id) } else { selection.insert(a.id) }
    notice = ""
    success = false
  }
  func request(_ account: ID, submit: Bool) {
    guard !testing, !busy, let g = game, account > 0 else { return }
    let keys = submit ? Set(chosen.map { $0.id }) : Set<String>()
    if submit && (!trusted || keys.isEmpty || keys != selection) { return }
    let dir = fm.temporaryDirectory.appendingPathComponent("Metas-Conquistas-" + UUID().uuidString)
    success = false
    do {
      try fm.createDirectory(
        at: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
      try String(g.id).write(
        to: dir.appendingPathComponent("steam_appid.txt"), atomically: true, encoding: .utf8)
      try JSONEncoder().encode(keys).write(
        to: dir.appendingPathComponent("selecao.json"), options: .atomic)
      let p = Process()
      p.executableURL = Bundle.main.executableURL
      p.currentDirectoryURL = dir
      p.arguments = ["--conquistas", String(g.id), String(account), String(getpid())]
      p.standardOutput = FileHandle.nullDevice
      p.standardError = FileHandle.nullDevice
      busy = true
      notice = submit ? "Aguardando confirmação da Steam…" : "Consultando conquistas na Steam…"
      p.terminationHandler = { [weak self] proc in
        let response = (try? Data(contentsOf: dir.appendingPathComponent("resultado.json"))).flatMap
        { try? JSONDecoder().decode(AwardReply.self, from: $0) }
        try? fm.removeItem(at: dir)
        DispatchQueue.main.async {
          guard let self = self else { return }
          self.busy = false
          self.notice =
            response?.message
            ?? "O processo foi interrompido. Atualize para verificar o estado na Steam."
          self.success = response?.confirmed == true
          if let r = response, !r.rows.isEmpty {
            self.rows = r.rows
            self.trusted = true
            self.selection = Set(eligible(r.rows, self.selection).map { $0.id })
            if submit {
              self.filter = 0
              self.query = ""
            }
          } else {
            self.trusted = false
            self.selection.removeAll()
          }
        }
      }
      try p.run()
      DispatchQueue.main.asyncAfter(deadline: .now() + 45) { if p.isRunning { p.terminate() } }
    } catch {
      busy = false
      notice = "Não consegui abrir o processo da Steam."
      try? fm.removeItem(at: dir)
    }
  }
}
private let awardArt = NSCache<NSString, NSImage>()
func awardBadge(_ g: ID, _ name: String) -> NSImage? {
  let id = String(name.prefix(40))
  guard id.count == 40, id.allSatisfy({ $0.isHexDigit }) else { return nil }
  if let img = awardArt.object(forKey: id as NSString) { return img }
  let url = root.appendingPathComponent("appcache/achievementscache/\(g)/\(id)")
  guard let img = NSImage(contentsOf: url) else { return nil }
  awardArt.setObject(img, forKey: id as NSString)
  return img
}
struct SearchBox: View {
  let hint: String
  @Binding var text: String
  var body: some View {
    HStack(spacing: 9) {
      Image(systemName: "magnifyingglass").foregroundColor(muted)
      TextField(hint, text: $text).textFieldStyle(.plain)
      if !text.isEmpty {
        Button {
          text = ""
        } label: {
          Image(systemName: "xmark.circle.fill").foregroundColor(muted)
        }.buttonStyle(.plain)
      }
    }.padding(.horizontal, 12).frame(height: 36).background(
      Color.white.opacity(0.065), in: RoundedRectangle(cornerRadius: 9))
  }
}
struct AwardRow: View {
  let item: Award
  let app: ID
  @ObservedObject var t: Trophies
  var body: some View {
    let chosen = t.selection.contains(item.id)
    let masked = item.hidden && !item.earned && !t.reveal
    Button {
      t.flip(item)
    } label: {
      HStack(spacing: 12) {
        ZStack {
          if !masked, let icon = awardBadge(app, item.icon) {
            Image(nsImage: icon).resizable().scaledToFill().saturation(
              item.earned || chosen ? 1 : 0.5)
          } else {
            Color.white.opacity(0.055)
            Image(systemName: masked ? "eye.slash" : "trophy").foregroundColor(muted)
          }
        }.frame(width: 43, height: 43).clipShape(RoundedRectangle(cornerRadius: 7))
        VStack(alignment: .leading, spacing: 4) {
          Text(masked ? "Conquista oculta" : item.title).font(.system(size: 14, weight: .semibold))
            .lineLimit(2)
          if masked {
            Text("Ative “Revelar ocultas” para ver os detalhes.").font(.caption).foregroundColor(
              muted)
          } else if !item.detail.isEmpty {
            Text(item.detail).font(.system(size: 12)).foregroundColor(muted).lineLimit(3).fixedSize(
              horizontal: false, vertical: true)
          }
        }.multilineTextAlignment(.leading)
        Spacer(minLength: 5)
        if item.earned {
          Label("Obtida", systemImage: "checkmark.seal.fill").font(.caption).foregroundColor(mint)
        } else if item.protected {
          Label("Restrita", systemImage: "lock.fill").font(.caption).foregroundColor(muted)
        } else {
          Image(systemName: chosen ? "checkmark.square.fill" : "square").font(.system(size: 19))
            .foregroundColor(chosen ? mint : muted)
        }
      }.padding(10).frame(minHeight: 64).background(
        chosen ? mint.opacity(0.11) : .clear, in: RoundedRectangle(cornerRadius: 10)
      ).contentShape(Rectangle())
    }.buttonStyle(.plain).disabled(item.earned || item.protected || t.busy || !t.trusted)
      .help(masked ? "Conquista oculta" : item.title + "\n" + item.detail)
  }
}
struct TrophyPane: View {
  @ObservedObject var m: Model
  @ObservedObject var t: Trophies
  var matching: [Game] {
    let term = normalize(t.gameQuery)
    let priority = m.plan.selected
    let first = priority.compactMap { m.byID[$0] }
    let rest = m.games.filter { !priority.contains($0.id) }
    return (first + rest).filter { $0.matches(term) }
  }
  var sidebar: some View {
    VStack(alignment: .leading, spacing: 14) {
      Text("Escolha um jogo").font(.system(size: 18, weight: .semibold))
      SearchBox(hint: "Buscar jogo ou AppID", text: $t.gameQuery)
      let games = matching
      if games.isEmpty {
        Text("Nenhum jogo encontrado.").foregroundColor(muted)
        Spacer()
      } else {
        ScrollView {
          LazyVStack(spacing: 4) {
            ForEach(games) { g in
              let current = g.id == t.game?.id
              Button {
                t.choose(g, m.user)
              } label: {
                HStack(spacing: 11) {
                  Art(game: g)
                  VStack(alignment: .leading, spacing: 4) {
                    Text(g.name).font(.system(size: 13, weight: .medium)).lineLimit(2)
                      .multilineTextAlignment(.leading)
                    if m.active[g.id] != nil {
                      Text("Em sessão").font(.caption).foregroundColor(mint)
                    } else {
                      Text(short(m.saved[g.id] ?? 0)).font(.caption).foregroundColor(muted)
                    }
                  }
                  Spacer(minLength: 3)
                  if current {
                    Image(systemName: "chevron.right").font(.caption).foregroundColor(mint)
                  }
                }.padding(9).background(
                  current ? mint.opacity(0.11) : .clear, in: RoundedRectangle(cornerRadius: 9)
                ).contentShape(Rectangle())
              }.buttonStyle(.plain).disabled(t.busy)
            }
          }
        }.id(t.gameQuery)
      }
    }.padding(19).frame(width: 310).frame(maxHeight: .infinity).background(panel)
  }
  var refresh: some View {
    Button {
      t.request(m.user, submit: false)
    } label: {
      Label("Consultar Steam", systemImage: "arrow.clockwise")
    }.disabled(!m.steam || t.busy || m.user == 0).help(
      "Consulta a Steam e pode mostrar o jogo como aberto por alguns segundos.")
  }
  func details(_ game: Game) -> some View {
    VStack(alignment: .leading, spacing: 13) {
      HStack(spacing: 12) {
        VStack(alignment: .leading, spacing: 6) {
          Text(game.name).font(.system(size: 19, weight: .bold)).lineLimit(2)
          if !t.rows.isEmpty {
            Text(
              t.trusted
                ? "\(t.unlocked) de \(t.rows.count) obtidas"
                : "\(t.rows.count) conquistas • Confirme seu progresso na Steam"
            ).foregroundColor(muted).font(.system(size: 12))
          }
        }
        Spacer()
        if t.busy { ProgressView().controlSize(.small) }
        refresh
      }
      if t.rows.isEmpty {
        Spacer()
        VStack(spacing: 12) {
          Image(systemName: "trophy").font(.system(size: 32)).foregroundColor(mint)
          Text("Sem lista local de conquistas").font(.headline)
          Text(
            "Use “Consultar Steam” para verificar o jogo. Ele pode aparecer em execução por alguns segundos."
          ).foregroundColor(muted).multilineTextAlignment(.center).frame(maxWidth: 330).lineSpacing(
            3)
        }.frame(maxWidth: .infinity)
        Spacer()
      } else {
        ProgressView(value: Double(t.unlocked), total: Double(max(t.rows.count, 1))).tint(mint)
        SearchBox(hint: "Buscar conquista ou descrição", text: $t.query)
        HStack {
          Picker("Estado", selection: $t.filter) {
            Text("Todas").tag(0)
            Text("Pendentes").tag(1)
            Text("Obtidas").tag(2)
            Text("Seleção (\(t.selection.count))").tag(3)
          }.labelsHidden().pickerStyle(.segmented).frame(maxWidth: 355)
          Spacer()
          Toggle("Revelar ocultas", isOn: $t.reveal).toggleStyle(.checkbox).font(.caption)
        }
        let list = t.filtered
        if list.isEmpty {
          Spacer()
          Text("Nenhuma conquista neste filtro.").foregroundColor(muted).frame(maxWidth: .infinity)
          Spacer()
        } else {
          ScrollView {
            LazyVStack(spacing: 2) {
              ForEach(list) { award in AwardRow(item: award, app: game.id, t: t) }
            }
          }.id("\(game.id)/\(t.filter)/\(t.query)")
        }
      }
      Rectangle().fill(lineColor).frame(height: 1)
      if !t.notice.isEmpty {
        Text(t.notice).font(.system(size: 12)).foregroundColor(t.success ? mint : .primary)
          .fixedSize(horizontal: false, vertical: true)
      } else if !m.steam {
        Text("Abra a Steam para consultar ou enviar conquistas.").foregroundColor(.orange)
      }
      HStack {
        Text("\(t.selection.count) selecionada\(t.selection.count==1 ? "" : "s")").foregroundColor(
          muted)
        if !t.selection.isEmpty {
          Button("Limpar") { t.selection.removeAll() }.buttonStyle(.link).disabled(t.busy)
        }
        Spacer()
        let enabled = t.trusted && !t.selection.isEmpty && m.steam && !t.busy && m.user > 0
        Button {
          t.review = true
        } label: {
          Label(
            t.selection.count > 1 ? "Adicionar conquistas" : "Adicionar conquista",
            systemImage: "plus"
          )
          .font(.system(size: 13, weight: .semibold)).foregroundColor(dark).padding(.horizontal, 19)
          .frame(height: 37)
          .background(enabled ? mint : muted.opacity(0.45), in: RoundedRectangle(cornerRadius: 9))
          .contentShape(Rectangle())
        }.buttonStyle(.plain).disabled(!enabled)
      }
    }.padding(22).frame(maxWidth: .infinity, maxHeight: .infinity)
  }
  var body: some View {
    HStack(spacing: 0) {
      sidebar
      Rectangle().fill(lineColor).frame(width: 1)
      if let g = t.game {
        details(g)
      } else {
        VStack(spacing: 14) {
          Image(systemName: "trophy").font(.system(size: 36)).foregroundColor(mint)
          Text("Selecione um jogo para ver as conquistas.").font(.headline)
          Text("Você poderá conferir a seleção antes de enviá-la à Steam.").foregroundColor(muted)
        }.frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }.onAppear {
      if t.game == nil && !testing, let g = m.selected.first { t.choose(g, m.user) }
      if testing, let g = m.byID[570940] {
        t.gameQuery = "dark souls"
        t.choose(g, m.user)
        t.selection = Set(
          t.rows.filter { !$0.earned && !$0.protected && !$0.hidden }.prefix(2).map { $0.id })
      }
    }.sheet(isPresented: $t.review) {
      VStack(alignment: .leading, spacing: 15) {
        Text("Confirmar conquistas").font(.title2.bold())
        Text(t.game?.name ?? "").font(.headline).foregroundColor(mint)
        ScrollView {
          VStack(alignment: .leading, spacing: 10) {
            ForEach(t.chosen) { a in
              Label(a.title, systemImage: "trophy").frame(maxWidth: .infinity, alignment: .leading)
            }
          }
        }.frame(height: min(185, CGFloat(t.chosen.count) * 30 + 20))
        Text(
          "Esta ação envia a seleção à conta conectada à Steam e pode ser permanente. A Valve proíbe forjar estatísticas e pode restringir a conta."
        ).foregroundColor(muted).fixedSize(horizontal: false, vertical: true)
        HStack {
          Spacer()
          Button("Cancelar") { t.review = false }.keyboardShortcut(.cancelAction)
          Button("Enviar à Steam") {
            t.review = false
            t.request(m.user, submit: true)
          }.disabled(t.busy || !m.steam || t.chosen.isEmpty)
        }
      }.padding(25).frame(width: 455).preferredColorScheme(.dark)
    }
  }
}

struct Dashboard: View {
  @State private var page = args.contains("--aba") ? 1 : 0
  @StateObject var trophies = Trophies()

  @ObservedObject var m: Model
  @FocusState var searching: Bool
  var body: some View {
    VStack(spacing: 0) {
      HStack(spacing: 12) {
        Image(systemName: "timer").font(.system(size: 25, weight: .medium)).foregroundColor(mint)
        Text("Metas de Jogo").font(.system(size: 21, weight: .bold))
        Spacer()
        Picker("Aba", selection: $page) {
          Text("Horas").tag(0)
          Text("Conquistas").tag(1)
        }.labelsHidden().pickerStyle(.segmented).frame(width: 212)
        Spacer()
        if !m.active.isEmpty {
          Text("\(m.active.count) em sessão").foregroundColor(mint).fontWeight(.medium)
        }
        Circle().fill(m.steam ? mint : .orange).frame(width: 7, height: 7)
        Text(m.steam ? "Steam aberta" : "Steam fechada").foregroundColor(muted)
        Button {
          m.reload()
        } label: {
          Image(systemName: "arrow.clockwise").padding(5)
        }.buttonStyle(.plain).help("Atualizar biblioteca e tempos")
      }.padding(.horizontal, 26).frame(height: 65)
      Rectangle().fill(lineColor).frame(height: 1)
      if page == 1 {
        TrophyPane(m: m, t: trophies)
      } else {
        if !m.error.isEmpty { Text(m.error).foregroundColor(.orange).padding(10) }
        HStack(spacing: 0) {
          VStack(alignment: .leading, spacing: 14) {
            HStack {
              Text("Biblioteca").font(.system(size: 19, weight: .semibold))
              Text("\(m.visible.count)").foregroundColor(muted).monospacedDigit()
              Spacer()
              Picker("", selection: $m.sort) {
                Text("Nome").tag(0)
                Text("Mais jogados").tag(1)
              }.labelsHidden().frame(width: 134).onChange(of: m.sort) { _, _ in m.filter() }
            }
            HStack(spacing: 10) {
              Image(systemName: "magnifyingglass").foregroundColor(muted)
              TextField("Buscar por nome ou AppID", text: $m.query).textFieldStyle(.plain).font(
                .system(size: 14)
              ).focused($searching)
                .onChange(of: m.query) { _, _ in m.filter() }
              if !m.query.isEmpty {
                Button {
                  m.query = ""
                  searching = true
                } label: {
                  Image(systemName: "xmark.circle.fill").foregroundColor(muted)
                }.buttonStyle(.plain)
              }
            }.padding(.horizontal, 13).frame(height: 40).background(
              Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 10))
            HStack {
              Text("JOGO")
              Spacer()
              Text("TEMPO NA STEAM")
            }.font(.system(size: 10, weight: .semibold)).tracking(1).foregroundColor(muted).padding(
              .horizontal, 10)
            if m.visible.isEmpty {
              Spacer()
              Text("Nenhum jogo encontrado").frame(maxWidth: .infinity).foregroundColor(muted)
              Spacer()
            } else {
              ScrollView {
                LazyVStack(spacing: 2) {
                  ForEach(m.visible) { game in LibraryRow(game: game, m: m) }
                }
              }.id(m.query + "#" + String(m.sort))
            }
          }.padding(.horizontal, 22).padding(.top, 22).padding(.bottom, 10).frame(
            minWidth: 420, maxWidth: .infinity, maxHeight: .infinity)
          Rectangle().fill(lineColor).frame(width: 1)
          VStack(alignment: .leading, spacing: 15) {
            HStack {
              Text("Minhas metas").font(.system(size: 19, weight: .semibold))
              Spacer()
              Text("\(m.selected.count)").monospacedDigit().foregroundColor(mint)
            }
            if m.selected.isEmpty {
              Spacer()
              VStack(spacing: 12) {
                Image(systemName: "checklist").font(.system(size: 32)).foregroundColor(mint)
                Text("Escolha seus jogos").font(.headline)
                Text("Clique em um jogo da biblioteca e informe quantas horas quer ter no total.")
                  .foregroundColor(muted).multilineTextAlignment(.center).lineSpacing(3).frame(
                    maxWidth: 245)
              }.frame(maxWidth: .infinity)
              Spacer()
            } else {
              ScrollView {
                VStack(spacing: 10) { ForEach(m.selected) { game in GoalRow(game: game, m: m) } }
              }
            }
            if m.lordran {
              Label("Dark Souls Remastered segue no app original.", systemImage: "lock.fill")
                .foregroundColor(muted).font(.caption).fixedSize(horizontal: false, vertical: true)
            }
            VStack(spacing: 9) {
              if !m.active.isEmpty {
                Button("Pausar todas as sessões deste app") { m.pauseAll() }.frame(
                  maxWidth: .infinity)
              }
              Button {
                m.start(m.ready)
              } label: {
                HStack {
                  Image(systemName: "play.fill")
                  Text(
                    m.ready.isEmpty
                      ? "Iniciar selecionados" : "Iniciar selecionados (\(m.ready.count))"
                  ).fontWeight(.semibold)
                }
                .foregroundColor(dark).frame(maxWidth: .infinity).frame(height: 42).background(
                  m.ready.isEmpty ? muted.opacity(0.45) : mint,
                  in: RoundedRectangle(cornerRadius: 10)
                ).contentShape(Rectangle())
              }.buttonStyle(.plain).disabled(m.ready.isEmpty)
              Text(
                "A parada usa o tempo estimado. Fechar a janela com sessões ativas minimiza o app. A Valve proíbe inflar horas e pode restringir a conta."
              ).font(.system(size: 11)).lineSpacing(2).foregroundColor(muted).frame(
                maxWidth: .infinity, alignment: .leading
              ).fixedSize(horizontal: false, vertical: true)
            }
          }.padding(22).frame(width: 366).frame(maxHeight: .infinity).background(panel)
        }
      }
    }.frame(minWidth: 840, minHeight: 526).background(dark).preferredColorScheme(.dark).tint(mint)
      .onAppear { searching = true }
  }
}
final class Delegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
  var model: Model!
  var window: NSWindow!
  func applicationDidFinishLaunching(_ note: Notification) {
    covers.countLimit = 220
    model = Model()
    if !testing, let idx = args.firstIndex(of: "--retomar"), idx + 1 < args.count {
      let resume = Set(args[idx + 1].split(separator: ",").compactMap { ID($0) })
      model.start(model.selected.filter { resume.contains($0.id) })
    }
    let frame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1200, height: 780)
    let rect = NSRect(
      x: 0, y: 0, width: min(1030, frame.width - 48), height: min(710, frame.height - 66))
    window = NSWindow(
      contentRect: rect, styleMask: [.titled, .closable, .resizable, .miniaturizable],
      backing: .buffered, defer: false)
    window.title = "Metas de Jogo"
    window.appearance = NSAppearance(named: .darkAqua)
    window.isReleasedWhenClosed = false
    window.delegate = self
    let host = NSHostingView(rootView: Dashboard(m: model))
    host.sizingOptions = [.minSize]
    window.contentView = host
    window.setContentSize(rect.size)
    window.center()
    let menu = NSMenu()
    let item = menu.addItem(withTitle: "Metas de Jogo", action: nil, keyEquivalent: "")
    let sub = NSMenu()
    sub.addItem(
      withTitle: "Minimizar", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m"
    )
    sub.addItem(
      withTitle: "Fechar", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    sub.addItem(
      withTitle: "Encerrar Metas de Jogo", action: #selector(NSApplication.terminate(_:)),
      keyEquivalent: "q")
    item.submenu = sub
    let edit = menu.addItem(withTitle: "Editar", action: nil, keyEquivalent: "")
    let edits = NSMenu(title: "Editar")
    for (n, s, k) in [
      ("Recortar", "cut:", "x"), ("Copiar", "copy:", "c"), ("Colar", "paste:", "v"),
      ("Selecionar tudo", "selectAll:", "a"),
    ] { edits.addItem(withTitle: n, action: NSSelectorFromString(s), keyEquivalent: k) }
    edit.submenu = edits
    NSApp.mainMenu = menu
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    if testing {
      DispatchQueue.main.asyncAfter(deadline: .now() + 1.25) {
        if let img = host.bitmapImageRepForCachingDisplay(in: host.bounds) {
          host.cacheDisplay(in: host.bounds, to: img)
          try? img.representation(using: .png, properties: [:])?.write(
            to: URL(fileURLWithPath: args.last!))
        }
        NSApp.terminate(nil)
      }
    }
  }
  func windowShouldClose(_ sender: NSWindow) -> Bool {
    if !model.active.isEmpty {
      sender.miniaturize(nil)
      return false
    }
    return true
  }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
  func applicationWillTerminate(_ n: Notification) { model.quit() }
}
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = Delegate()
app.delegate = delegate
app.run()
