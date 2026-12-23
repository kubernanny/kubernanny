import Foundation
#if canImport(ActivityKit)
import ActivityKit

/// Starts, updates and ends the Live Activity of a cluster with open problems
/// (LiveIncidentAttributes; docs/NOTIFICATIONS.md, "Live notification"). The
/// same rules as Android's LiveIncident.java:
///
/// - the setting per phone: "off" (default), "outages", "all", kept in
///   UserDefaults under `kubernanny.live.mode` (written by the push plugin);
/// - iOS lets only the app in the foreground START an activity (push-to-start
///   would need cleartext content in an APNs push, which Kubernanny never
///   sends), so the app reports the state it shows (the plugin's `syncLive`);
///   in the background, the sealed status push (AppDelegate) only updates or
///   ends one that runs;
/// - it ends when nothing it counts is open any more, or the setting is off.
///
/// Between the hourly status pushes and the app being opened, the counts can
/// be up to an hour old; the clock keeps running on its own. The ordinary
/// alert push still says at once when something changes.
///
/// The push plugin lives in its own Swift package and cannot see this type,
/// so it talks to it through NotificationCenter (`liveModeChanged`,
/// `liveSync`, `liveEnded`); observePlugin wires that up at launch.
@available(iOS 16.2, *)
enum LiveIncidents {
    static let modeKey = "kubernanny.live.mode"
    static let modeChanged = Notification.Name("KubernannyLiveModeChanged")
    static let syncRequested = Notification.Name("KubernannyLiveSync")
    static let ended = Notification.Name("KubernannyLiveEnded")

    static var mode: String {
        let m = UserDefaults.standard.string(forKey: modeKey) ?? "off"
        return ["outages", "all"].contains(m) ? m : "off"
    }

    static func observePlugin() {
        NotificationCenter.default.addObserver(forName: modeChanged, object: nil, queue: .main) { _ in
            // A new setting re-applies the current state, whose check time is not newer.
            for key in UserDefaults.standard.dictionaryRepresentation().keys where key.hasPrefix("kubernanny.live.applied.") {
                UserDefaults.standard.removeObject(forKey: key)
            }
            guard mode == "off" else { return }
            Task {
                for activity in Activity<LiveIncidentAttributes>.activities {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
            }
        }
        // Push was turned off for the cluster, or the cluster removed.
        NotificationCenter.default.addObserver(forName: ended, object: nil, queue: .main) { note in
            guard let id = note.userInfo?["clusterId"] as? String else { return }
            UserDefaults.standard.removeObject(forKey: "kubernanny.live.applied.\(id)")
            Task {
                for activity in Activity<LiveIncidentAttributes>.activities where activity.attributes.clusterId == id {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
            }
        }
        NotificationCenter.default.addObserver(forName: syncRequested, object: nil, queue: .main) { note in
            let clusters = (note.userInfo?["clusters"] as? [[String: Any]]) ?? []
            Task {
                for c in clusters {
                    guard let id = c["id"] as? String else { continue }
                    await sync(
                        clusterId: id,
                        clusterName: c["name"] as? String ?? "",
                        critical: (c["critical"] as? NSNumber)?.intValue ?? 0,
                        warning: (c["warning"] as? NSNumber)?.intValue ?? 0,
                        since: (c["since"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) },
                        first: c["first"] as? String,
                        checkedAt: (c["checkedAt"] as? NSNumber)?.doubleValue,
                        foreground: true
                    )
                }
            }
        }
    }

    /// Only a state checked strictly later than the one last applied to the cluster's activity (as the widget does,
    /// WidgetPushStatus): a delayed or replayed status push, fresh by its sealed time, cannot revert or end it.
    static func isNewer(clusterId: String, checkedAt: Double?) -> Bool {
        guard let checkedAt else { return false }
        let key = "kubernanny.live.applied.\(clusterId)"
        if let last = UserDefaults.standard.object(forKey: key) as? Double, checkedAt <= last {
            return false
        }
        UserDefaults.standard.set(checkedAt, forKey: key)
        return true
    }

    static func sync(clusterId: String, clusterName: String, critical: Int, warning: Int, since: Date?, first: String?, checkedAt: Double?, foreground: Bool) async {
        guard isNewer(clusterId: clusterId, checkedAt: checkedAt) else { return }
        let m = mode
        let counted = m == "off" ? 0 : critical + (m == "all" ? warning : 0)
        let running = Activity<LiveIncidentAttributes>.activities.first { $0.attributes.clusterId == clusterId }
        if counted == 0 {
            await running?.end(nil, dismissalPolicy: .immediate)
            return
        }
        let state = LiveIncidentAttributes.ContentState(
            critical: critical,
            warning: m == "all" ? warning : 0,
            since: since ?? Date(),
            first: first
        )
        let content = ActivityContent(state: state, staleDate: nil)
        if let running {
            await running.update(content)
        } else if foreground {
            guard ActivityAuthorizationInfo().areActivitiesEnabled else {
                NSLog("Kubernanny: Live Activities are switched off for the app")
                return
            }
            do {
                _ = try Activity.request(
                    attributes: LiveIncidentAttributes(clusterId: clusterId, clusterName: clusterName),
                    content: content,
                    pushType: nil // never a push token: updates come from the sealed pushes, opened on the phone
                )
            } catch {
                NSLog("Kubernanny: Live Activity not started: %@", String(describing: error))
            }
        }
    }

    /// From an opened status push (StatusPush.opened): only updates or ends.
    static func sync(clusterId: String, status: [String: Any]) async {
        let since = (status["f"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) }
        let first = ((status["i"] as? [[String: Any]])?.first?["t"]) as? String
        let name = Activity<LiveIncidentAttributes>.activities.first { $0.attributes.clusterId == clusterId }?.attributes.clusterName ?? ""
        await sync(
            clusterId: clusterId,
            clusterName: name,
            critical: (status["c"] as? NSNumber)?.intValue ?? 0,
            warning: (status["n"] as? NSNumber)?.intValue ?? 0,
            since: since,
            first: first,
            checkedAt: (status["a"] as? NSNumber)?.doubleValue,
            foreground: false
        )
    }
}
#endif
