import Foundation
#if canImport(ActivityKit)
import ActivityKit

/// Starts, updates and ends the Live Activity of a cluster with open problems
/// (LiveIncidentAttributes; docs/NOTIFICATIONS.md, "Live notification"). The
/// same rules as Android's LiveIncident.java:
///
/// - the setting per phone: "off" (default), "outages", "all", kept in
///   UserDefaults under `kubernanny.live.mode`;
/// - iOS lets only the app in the foreground START an activity (push-to-start
///   would need cleartext content in an APNs push, which Kubernanny never
///   sends), so `sync(…, foreground: true)` comes from the app when it shows a
///   cluster's state; in the background (the sealed status push,
///   AppDelegate/StatusPush) it only updates or ends one that runs;
/// - it ends when nothing it counts is open any more, or the setting is off.
///
/// Updates arrive with the hourly status push and whenever the app is opened:
/// iOS gives an app no way to update a Live Activity from an alert push
/// without a push token in clear, so between those the clock keeps running on
/// its own and the counts may be up to an hour old. The ordinary alert push
/// still says at once when something changes.
///
/// NOT YET BUILT: needs `NSSupportsLiveActivities = YES` in App/Info.plist,
/// this file in the App target, LiveIncidentAttributes.swift in App and
/// widget targets, and a JS bridge for `sync`/the mode (see the PR).
@available(iOS 16.1, *)
enum LiveIncidents {
    static let modeKey = "kubernanny.live.mode"

    static var mode: String {
        let m = UserDefaults.standard.string(forKey: modeKey) ?? "off"
        return ["outages", "all"].contains(m) ? m : "off"
    }

    static func setMode(_ mode: String) async {
        UserDefaults.standard.set(["outages", "all"].contains(mode) ? mode : "off", forKey: modeKey)
        if self.mode == "off" {
            for activity in Activity<LiveIncidentAttributes>.activities {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
    }

    /// `status` is the push status `w` (l, c, n, a, f, i) or the same counts from the app.
    static func sync(clusterId: String, clusterName: String, critical: Int, warning: Int, since: Date?, first: String?, foreground: Bool) async {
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
        if let running {
            await running.update(using: state)
        } else if foreground, ActivityAuthorizationInfo().areActivitiesEnabled {
            _ = try? Activity.request(
                attributes: LiveIncidentAttributes(clusterId: clusterId, clusterName: clusterName),
                contentState: state,
                pushType: nil // never a push token: updates come from the sealed pushes, opened on the phone
            )
        }
    }

    /// From an opened status push (StatusPush.handle): only updates or ends.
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
            foreground: false
        )
    }
}
#endif
