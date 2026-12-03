package app.kubernanny.push;

/**
 * Whether the cluster's live notification (docs/NOTIFICATIONS.md, "Live
 * notification") is shown, updated or removed after a push, and what it says
 * in counts. Plain Java, so a JVM test runs it without Android
 * (LiveIncidentTest); LiveNotification turns the decision into an ongoing
 * notification, promoted to a Live Update on Android 16.
 *
 * Rules:
 * - the person's setting per phone: "off" (default), "outages" (only
 *   critical problems keep it), "all" (warnings too);
 * - only an alert push (one that was shown) starts it, so the hourly status
 *   push for the widget never makes one appear for a problem nobody was told
 *   about; a status push updates or ends one that is already there;
 * - it ends when nothing it counts is open any more, or the setting is off.
 */
final class LiveIncident {
    static final String OFF = "off";
    static final String OUTAGES = "outages";
    static final String ALL = "all";

    enum Action { NONE, SHOW, CANCEL }

    static final class Decision {
        final Action action;
        final int critical;
        final int warning;
        /** When the clock starts: the oldest open problem (`f`), else the push's own time. */
        final long since;

        Decision(Action action, int critical, int warning, long since) {
            this.action = action;
            this.critical = critical;
            this.warning = warning;
            this.since = since;
        }
    }

    private LiveIncident() {}

    static String normalizeMode(String mode) {
        return OUTAGES.equals(mode) || ALL.equals(mode) ? mode : OFF;
    }

    /**
     * @param mode    the setting ("off", "outages", "all"; anything else is off)
     * @param alert   the push was an alert that was shown (not a status push)
     * @param showing the cluster's live notification is on screen now
     * @param since   `f` of the push status, or null (older agents)
     * @param sealed  the push's sealed time, the fallback for `since`
     */
    static Decision decide(String mode, boolean alert, boolean showing, int critical, int warning, Long since, long sealed) {
        String m = normalizeMode(mode);
        int counted = OFF.equals(m) ? 0 : critical + (ALL.equals(m) ? warning : 0);
        long start = since != null && since > 0 && since <= sealed ? since : sealed;
        if (counted == 0) {
            return new Decision(showing ? Action.CANCEL : Action.NONE, critical, warning, start);
        }
        if (showing || alert) {
            return new Decision(Action.SHOW, critical, ALL.equals(m) ? warning : 0, start);
        }
        return new Decision(Action.NONE, critical, warning, start);
    }

    /**
     * Whether a state checked at `checkedAt` may be applied after the one last
     * applied (`last`, null when none): only a strictly newer check, as the
     * widget does (WidgetPushStatus.merge). A delayed or replayed push, fresh
     * by its sealed time but older than what is shown, must not bring back or
     * end the notification. A state without a check time is not applied.
     */
    static boolean newer(Long last, Long checkedAt) {
        return checkedAt != null && (last == null || checkedAt > last);
    }

    /** The short text of the status bar chip (Android 16 promoted notifications keep it to a few characters). */
    static String chip(int critical, int warning) {
        if (critical > 0) {
            return "🔴 " + critical;
        }
        return "🟡 " + warning;
    }

    /** The cluster name from a push title "homelab: 2 problems", or null. */
    static String clusterFromTitle(String title) {
        if (title == null) {
            return null;
        }
        int colon = title.indexOf(':');
        return colon > 0 ? title.substring(0, colon).trim() : null;
    }
}
