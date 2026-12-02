import SwiftUI
import WidgetKit
#if canImport(ActivityKit)
import ActivityKit

/// Draws LiveIncidentAttributes: the Lock Screen banner and the Dynamic
/// Island. Register it in KubernannyWidgets (KubernannyWidget.swift) inside
/// `if #available(iOSApplicationExtension 16.1, *)`.
///
/// NOT YET BUILT: written without Xcode; build and look at it on a device
/// with a Dynamic Island and on one without.
@available(iOSApplicationExtension 16.1, *)
struct LiveIncidentActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: LiveIncidentAttributes.self) { context in
            LiveIncidentBanner(name: context.attributes.clusterName, state: context.state)
                .padding()
                .widgetURL(LiveIncidentActivity.link(context.attributes.clusterId))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label(context.attributes.clusterName, systemImage: "exclamationmark.octagon.fill")
                        .foregroundStyle(context.state.critical > 0 ? .red : .yellow)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(context.state.since, style: .timer)
                        .monospacedDigit()
                        .multilineTextAlignment(.trailing)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text(LiveIncidentBanner.counts(context.state))
                        .font(.subheadline)
                    if let first = context.state.first {
                        Text(first).font(.caption).lineLimit(2).foregroundStyle(.secondary)
                    }
                }
            } compactLeading: {
                Image(systemName: "exclamationmark.octagon.fill")
                    .foregroundStyle(context.state.critical > 0 ? .red : .yellow)
            } compactTrailing: {
                Text("\(context.state.critical > 0 ? context.state.critical : context.state.warning)")
                    .monospacedDigit()
            } minimal: {
                Image(systemName: "exclamationmark.octagon.fill")
                    .foregroundStyle(context.state.critical > 0 ? .red : .yellow)
            }
            .widgetURL(LiveIncidentActivity.link(context.attributes.clusterId))
        }
    }

    static func link(_ clusterId: String) -> URL? {
        var c = URLComponents()
        c.scheme = "kubernanny"
        c.host = "cluster"
        c.queryItems = [URLQueryItem(name: "id", value: clusterId)]
        return c.url
    }
}

@available(iOSApplicationExtension 16.1, *)
struct LiveIncidentBanner: View {
    let name: String
    let state: LiveIncidentAttributes.ContentState

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: "exclamationmark.octagon.fill")
                .font(.title2)
                .foregroundStyle(state.critical > 0 ? .red : .yellow)
            VStack(alignment: .leading, spacing: 2) {
                Text("\(name): \(LiveIncidentBanner.counts(state))").font(.headline)
                if let first = state.first {
                    Text(first).font(.subheadline).lineLimit(2).foregroundStyle(.secondary)
                }
            }
            Spacer()
            Text(state.since, style: .timer).monospacedDigit().font(.headline)
        }
    }

    /// "2 outages, 1 warning", localized through Localizable.strings of the widget (keys below).
    static func counts(_ s: LiveIncidentAttributes.ContentState) -> String {
        let outages = String.localizedStringWithFormat(NSLocalizedString("live.outages %d", comment: ""), s.critical)
        let warnings = String.localizedStringWithFormat(NSLocalizedString("live.warnings %d", comment: ""), s.warning)
        if s.critical > 0 && s.warning > 0 {
            return "\(outages), \(warnings)"
        }
        return s.critical > 0 ? outages : warnings
    }
}
#endif
