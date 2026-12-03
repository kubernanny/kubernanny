package app.kubernanny.push;

/** When the live notification appears, updates and ends. Plain JVM, no Android. */
public final class LiveIncidentTest {
    public static void main(String[] args) {
        long sealed = 1_795_000_000_000L;
        long since = sealed - 20 * 60_000L;

        // Off (the default, and anything unknown): never shown, an old one goes.
        check(LiveIncident.decide("off", true, false, 2, 1, since, sealed).action, LiveIncident.Action.NONE);
        check(LiveIncident.decide("bogus", true, true, 2, 1, since, sealed).action, LiveIncident.Action.CANCEL);

        // An alert starts it, with the clock from the oldest problem.
        LiveIncident.Decision d = LiveIncident.decide("outages", true, false, 1, 3, since, sealed);
        check(d.action, LiveIncident.Action.SHOW);
        check(d.since, since);
        check(d.warning, 0);

        // A status push never starts one, but keeps one that is there up to date.
        check(LiveIncident.decide("outages", false, false, 1, 0, since, sealed).action, LiveIncident.Action.NONE);
        check(LiveIncident.decide("outages", false, true, 1, 0, since, sealed).action, LiveIncident.Action.SHOW);

        // "outages": warnings alone do not keep it; "all": they do.
        check(LiveIncident.decide("outages", false, true, 0, 2, since, sealed).action, LiveIncident.Action.CANCEL);
        check(LiveIncident.decide("all", true, false, 0, 2, since, sealed).action, LiveIncident.Action.SHOW);
        check(LiveIncident.decide("all", true, false, 0, 2, since, sealed).warning, 2);

        // Resolved: it goes.
        check(LiveIncident.decide("all", true, true, 0, 0, null, sealed).action, LiveIncident.Action.CANCEL);

        // Without `f` (older agents), or with one from the future, the clock starts at the push.
        check(LiveIncident.decide("all", true, false, 1, 0, null, sealed).since, sealed);
        check(LiveIncident.decide("all", true, false, 1, 0, sealed + 1, sealed).since, sealed);

        // Only a strictly newer check is applied: a replayed or delayed push changes nothing.
        check(LiveIncident.newer(null, 5L), true);
        check(LiveIncident.newer(5L, 6L), true);
        check(LiveIncident.newer(5L, 5L), false);
        check(LiveIncident.newer(5L, 4L), false);
        check(LiveIncident.newer(null, null), false);

        check(LiveIncident.chip(2, 1), "🔴 2");
        check(LiveIncident.chip(0, 3), "🟡 3");
        check(LiveIncident.clusterFromTitle("homelab: 2 problems"), "homelab");
        check(LiveIncident.clusterFromTitle("no colon"), null);
        System.out.println("LiveIncident.java: shown on an alert, kept by status pushes, gone when resolved");
    }

    private static void check(Object actual, Object expected) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError("expected " + expected + ", got " + actual);
        }
    }
}
