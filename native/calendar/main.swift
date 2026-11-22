// recto-calendar: Recto's bridge to the Mac's calendars (EventKit) - every
// calendar added to the Calendar app: iCloud, Google, Exchange and the rest.
//
// One JSON request per line on stdin, one JSON answer per line on stdout, in
// order, each with the request's `id`. When the calendars change outside Recto,
// a line `{"event":"changed"}` is written between answers.
//
// Times are ISO 8601 with an offset; an all-day event's are the start of its
// first day and the start of the day after its last, in the Mac's time zone.
import EventKit
import Foundation

let store = EKEventStore()
let out = FileHandle.standardOutput
let writeLock = NSLock()

func send(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object) else { return }
  writeLock.lock()
  out.write(data)
  out.write("\n".data(using: .utf8)!)
  writeLock.unlock()
}

let iso: ISO8601DateFormatter = {
  let f = ISO8601DateFormatter()
  f.formatOptions = [.withInternetDateTime]
  f.timeZone = TimeZone.current
  return f
}()

func date(_ value: Any?) -> Date? {
  guard let text = value as? String else { return nil }
  return iso.date(from: text)
}

func status() -> String {
  switch EKEventStore.authorizationStatus(for: .event) {
  case .fullAccess: return "granted"
  case .writeOnly: return "write-only"
  case .denied: return "denied"
  case .restricted: return "restricted"
  case .notDetermined: return "not-asked"
  @unknown default: return "unknown"
  }
}

func hex(_ color: CGColor?) -> String {
  guard let srgb = CGColorSpace(name: CGColorSpace.sRGB),
    let c = color?.converted(to: srgb, intent: .defaultIntent, options: nil),
    let p = c.components, p.count >= 3
  else { return "#888888" }
  return String(format: "#%02x%02x%02x", Int(p[0] * 255), Int(p[1] * 255), Int(p[2] * 255))
}

func calendarJSON(_ cal: EKCalendar) -> [String: Any] {
  ["id": cal.calendarIdentifier, "title": cal.title, "color": hex(cal.cgColor), "writable": cal.allowsContentModifications, "account": cal.source.title]
}

/// An event as Recto reads it. `occurrence` tells one occurrence of a repeating event from the others.
func eventJSON(_ e: EKEvent) -> [String: Any] {
  var item: [String: Any] = [
    "id": e.eventIdentifier ?? "",
    "occurrence": iso.string(from: e.occurrenceDate ?? e.startDate),
    "calendar": e.calendar.calendarIdentifier,
    "title": e.title ?? "",
    "start": iso.string(from: e.startDate),
    "end": iso.string(from: e.endDate),
    "allDay": e.isAllDay,
    "repeats": e.hasRecurrenceRules,
    "writable": e.calendar.allowsContentModifications,
  ]
  if let location = e.location, !location.isEmpty { item["location"] = location }
  if let notes = e.notes, !notes.isEmpty { item["notes"] = notes }
  if let url = e.url { item["url"] = url.absoluteString }
  return item
}

/// The event a request means: by id, and for a repeating one the occurrence that starts at `occurrence`.
func find(_ req: [String: Any]) -> EKEvent? {
  guard let id = req["id"] as? String, let first = store.event(withIdentifier: id) else { return nil }
  guard first.hasRecurrenceRules, let at = date(req["occurrence"]) else { return first }
  let window = store.predicateForEvents(withStart: at.addingTimeInterval(-1), end: at.addingTimeInterval(86_400 * 2), calendars: [first.calendar])
  return store.events(matching: window).first { $0.eventIdentifier == id && ($0.occurrenceDate ?? $0.startDate) == at } ?? first
}

func handle(_ req: [String: Any]) -> [String: Any] {
  guard let kind = req["kind"] as? String else { return ["ok": false, "error": "No kind."] }
  switch kind {
  case "status":
    return ["ok": true, "status": status()]

  case "request":
    let done = DispatchSemaphore(value: 0)
    var granted = false
    store.requestFullAccessToEvents { ok, _ in
      granted = ok
      done.signal()
    }
    done.wait()
    store.reset()
    return ["ok": true, "granted": granted, "status": status()]

  case "calendars":
    return ["ok": true, "calendars": store.calendars(for: .event).map(calendarJSON)]

  case "events":
    guard let from = date(req["from"]), let to = date(req["to"]) else { return ["ok": false, "error": "A range is needed."] }
    let wanted = req["calendars"] as? [String]
    let calendars = wanted.map { ids in store.calendars(for: .event).filter { ids.contains($0.calendarIdentifier) } }
    if let calendars, calendars.isEmpty { return ["ok": true, "events": [[String: Any]]()] }
    let events = store.events(matching: store.predicateForEvents(withStart: from, end: to, calendars: calendars))
    return ["ok": true, "events": events.map(eventJSON)]

  case "create":
    guard let calId = req["calendar"] as? String, let cal = store.calendar(withIdentifier: calId) else { return ["ok": false, "error": "No such calendar."] }
    guard cal.allowsContentModifications else { return ["ok": false, "error": "That calendar can't be changed."] }
    guard let start = date(req["start"]), let end = date(req["end"]), end >= start else { return ["ok": false, "error": "A start and an end are needed."] }
    let e = EKEvent(eventStore: store)
    e.calendar = cal
    e.title = (req["title"] as? String) ?? ""
    e.startDate = start
    e.endDate = end
    e.isAllDay = (req["allDay"] as? Bool) ?? false
    do {
      try store.save(e, span: .thisEvent, commit: true)
      return ["ok": true, "event": eventJSON(e)]
    } catch {
      return ["ok": false, "error": error.localizedDescription]
    }

  case "update":
    guard let e = find(req) else { return ["ok": false, "error": "That event is gone."] }
    guard e.calendar.allowsContentModifications else { return ["ok": false, "error": "That calendar can't be changed."] }
    if let title = req["title"] as? String { e.title = title }
    if let start = date(req["start"]) { e.startDate = start }
    if let end = date(req["end"]) { e.endDate = end }
    if let allDay = req["allDay"] as? Bool { e.isAllDay = allDay }
    if let location = req["location"] as? String { e.location = location.isEmpty ? nil : location }
    if let calId = req["calendar"] as? String, let cal = store.calendar(withIdentifier: calId), cal.allowsContentModifications { e.calendar = cal }
    if e.endDate < e.startDate { return ["ok": false, "error": "It would end before it starts."] }
    // A repeating event: only this occurrence, unless asked for all.
    let span: EKSpan = (req["all"] as? Bool) == true ? .futureEvents : .thisEvent
    do {
      try store.save(e, span: span, commit: true)
      return ["ok": true, "event": eventJSON(e)]
    } catch {
      return ["ok": false, "error": error.localizedDescription]
    }

  case "delete":
    guard let e = find(req) else { return ["ok": false, "error": "That event is gone."] }
    guard e.calendar.allowsContentModifications else { return ["ok": false, "error": "That calendar can't be changed."] }
    let span: EKSpan = (req["all"] as? Bool) == true ? .futureEvents : .thisEvent
    do {
      try store.remove(e, span: span, commit: true)
      return ["ok": true]
    } catch {
      return ["ok": false, "error": error.localizedDescription]
    }

  default:
    return ["ok": false, "error": "Unknown request \(kind)."]
  }
}

// Changes made in the Calendar app, on the phone or by a sync: Recto reads again.
NotificationCenter.default.addObserver(forName: .EKEventStoreChanged, object: store, queue: nil) { _ in
  send(["event": "changed"])
}

// Requests are read off the main thread, which runs the loop EventKit's notifications need.
DispatchQueue.global().async {
  while let line = readLine() {
    guard let data = line.data(using: .utf8), let req = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      send(["ok": false, "error": "Not a request."])
      continue
    }
    var answer = handle(req)
    if let id = req["id"] { answer["id"] = id }
    send(answer)
  }
  exit(0)
}
RunLoop.main.run()
