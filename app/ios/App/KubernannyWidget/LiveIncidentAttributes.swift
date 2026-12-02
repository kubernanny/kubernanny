import Foundation
#if canImport(ActivityKit)
import ActivityKit

/// The Live Activity of a cluster with open problems (docs/NOTIFICATIONS.md,
/// "Live notification"): on the Lock Screen and in the Dynamic Island while
/// problems are open, counting up since the oldest began.
///
/// Must be a member of BOTH the App target (which starts, updates and ends
/// the activity, LiveIncidents.swift) and the KubernannyWidget target (which
/// draws it, LiveIncidentActivity.swift): ActivityKit matches the two by this
/// type. Not in the Xcode project yet: add it to both targets.
@available(iOS 16.1, *)
struct LiveIncidentAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var critical: Int
        var warning: Int
        /// When the oldest counted problem began (`f` of the push status).
        var since: Date
        /// The worst problem's title; nil with `detail: minimal`.
        var first: String?
    }

    /// The app's own cluster id (a tap opens kubernanny://cluster?id=…).
    var clusterId: String
    /// The name the person gave the cluster.
    var clusterName: String
}
#endif
