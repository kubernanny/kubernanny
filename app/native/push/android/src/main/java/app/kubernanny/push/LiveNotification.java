package app.kubernanny.push;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The live notification of a cluster with open problems
 * (docs/NOTIFICATIONS.md, "Live notification"): one ongoing notification per
 * cluster that says how many problems are open and counts up since the
 * oldest began, updated by every push and removed when they are resolved.
 * LiveIncident decides; this class only draws.
 *
 * On Android 16 it asks to be promoted to a Live Update
 * (EXTRA_REQUEST_PROMOTED_ONGOING, with POST_PROMOTED_NOTIFICATIONS in the
 * manifest): the system then shows it as a chip in the status bar and at the
 * top of the lock screen. OEM skins that build on it (OnePlus OxygenOS
 * "Live Alerts", Samsung's Now Bar) pick it up from there; older Android
 * shows an ordinary ongoing notification. Promotion needs an ongoing
 * notification with a title, no custom view, not colorized, and a channel
 * above IMPORTANCE_MIN.
 *
 * The decision logic is tested on the JVM (LiveIncidentTest). Drawn and
 * checked on the Android 16 emulator (API 36.0, which shows it as an ongoing
 * notification; promotion needs 36.1); not yet checked on a OnePlus.
 */
final class LiveNotification {
    static final String CHANNEL = "kubernanny-live";
    /** Its own tag per cluster, apart from the stacked pushes (tag = cluster id), so NotificationStack never trims it. */
    static final String TAG_PREFIX = "live:";
    static final int ID = 1;
    static final String PREFS = "kubernanny.live";
    static final String MODE = "mode";

    // Android 16 extras by their string values, so the code also builds against an older compileSdk.
    private static final String EXTRA_REQUEST_PROMOTED_ONGOING = "android.requestPromotedOngoing";
    private static final String EXTRA_SHORT_CRITICAL_TEXT = "android.shortCriticalText";

    private LiveNotification() {}

    static String mode(Context context) {
        return LiveIncident.normalizeMode(prefs(context).getString(MODE, LiveIncident.OFF));
    }

    static void setMode(Context context, String mode) {
        String m = LiveIncident.normalizeMode(mode);
        // A new setting applies with the next push even if its check is not newer than the last one applied.
        SharedPreferences.Editor edit = prefs(context).edit().putString(MODE, m);
        for (String key : prefs(context).getAll().keySet()) {
            if (key.startsWith("applied:")) {
                edit.remove(key);
            }
        }
        edit.apply();
        if (LiveIncident.OFF.equals(m)) {
            cancelAll(context);
        }
    }

    /** Push was turned off for the cluster, or the cluster removed. */
    static void end(Context context, String clusterId) {
        prefs(context).edit().remove("applied:" + clusterId).apply();
        context.getSystemService(NotificationManager.class).cancel(TAG_PREFIX + clusterId, ID);
    }

    /** After a push that opened: show, update or remove the cluster's live notification. */
    static void apply(Context context, String clusterId, JSONObject status, String title, boolean alert, long sealedAt) {
        if (status == null) {
            return;
        }
        // Only a state newer than the one last applied (LiveIncident.newer): a replay cannot revert or end it.
        Long checkedAt = status.opt("a") instanceof Number ? status.optLong("a") : null;
        String appliedKey = "applied:" + clusterId;
        Long last = prefs(context).contains(appliedKey) ? prefs(context).getLong(appliedKey, 0) : null;
        if (!LiveIncident.newer(last, checkedAt)) {
            return;
        }
        prefs(context).edit().putLong(appliedKey, checkedAt).apply();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        boolean showing = isShowing(manager, clusterId);
        Long since = status.opt("f") instanceof Number ? status.optLong("f") : null;
        LiveIncident.Decision d = LiveIncident.decide(mode(context), alert, showing, status.optInt("c", 0), status.optInt("n", 0), since, sealedAt);
        if (d.action == LiveIncident.Action.CANCEL) {
            manager.cancel(TAG_PREFIX + clusterId, ID);
        } else if (d.action == LiveIncident.Action.SHOW) {
            show(context, manager, clusterId, clusterName(context, clusterId, title), d, firstProblem(status));
        }
    }

    private static void show(Context context, NotificationManager manager, String clusterId, String cluster, LiveIncident.Decision d, String first) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL) == null) {
            // DEFAULT, not LOW: LOW files it under "Silent" at the bottom of the shade, the wrong place for an open outage.
            // No sound on the channel; setSilent below keeps updates quiet too (the alert push before it made the sound).
            NotificationChannel channel = new NotificationChannel(CHANNEL, context.getString(R.string.kn_live_channel), NotificationManager.IMPORTANCE_DEFAULT);
            channel.setSound(null, null);
            channel.enableVibration(false);
            manager.createNotificationChannel(channel);
        }
        String counts = d.critical > 0 && d.warning > 0
            ? context.getResources().getQuantityString(R.plurals.kn_live_outages, d.critical, d.critical) + ", "
                + context.getResources().getQuantityString(R.plurals.kn_live_warnings, d.warning, d.warning)
            : d.critical > 0
                ? context.getResources().getQuantityString(R.plurals.kn_live_outages, d.critical, d.critical)
                : context.getResources().getQuantityString(R.plurals.kn_live_warnings, d.warning, d.warning);
        Bundle extras = new Bundle();
        extras.putBoolean(EXTRA_REQUEST_PROMOTED_ONGOING, true);
        extras.putString(EXTRA_SHORT_CRITICAL_TEXT, LiveIncident.chip(d.critical, d.warning));
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.kn_push_icon)
            .setContentTitle(cluster + ": " + counts)
            .setContentText(first != null ? first : context.getString(R.string.kn_live_open))
            .setWhen(d.since)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .addExtras(extras)
            .setContentIntent(tap(context, clusterId));
        try {
            NotificationManagerCompat.from(context).notify(TAG_PREFIX + clusterId, ID, builder.build());
        } catch (SecurityException noPermission) {
            // Notifications were turned off for the app since.
        }
    }

    private static PendingIntent tap(Context context, String clusterId) {
        Intent open = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (open == null) {
            return null;
        }
        open.setAction(Intent.ACTION_VIEW);
        open.setData(new Uri.Builder().scheme("kubernanny").authority("cluster").appendQueryParameter("id", clusterId).build());
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, ("live" + clusterId).hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static boolean isShowing(NotificationManager manager, String clusterId) {
        for (StatusBarNotification n : manager.getActiveNotifications()) {
            if ((TAG_PREFIX + clusterId).equals(n.getTag()) && n.getId() == ID) {
                return true;
            }
        }
        return false;
    }

    private static void cancelAll(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (StatusBarNotification n : manager.getActiveNotifications()) {
            if (n.getTag() != null && n.getTag().startsWith(TAG_PREFIX)) {
                manager.cancel(n.getTag(), n.getId());
            }
        }
    }

    /** The worst open problem's title, when the agent sends titles (not with `detail: minimal`). */
    private static String firstProblem(JSONObject status) {
        JSONArray items = status.optJSONArray("i");
        JSONObject first = items == null ? null : items.optJSONObject(0);
        return first == null ? null : first.optString("t", null);
    }

    /** The name the person gave the cluster (widget storage), else the push title's, else the app's. */
    private static String clusterName(Context context, String clusterId, String title) {
        try {
            String stored = context.getSharedPreferences(WidgetPushStatus.FILE, Context.MODE_PRIVATE).getString(WidgetPushStatus.KEY, null);
            JSONArray list = stored == null ? new JSONArray() : new JSONArray(stored);
            for (int i = 0; i < list.length(); i++) {
                JSONObject entry = list.optJSONObject(i);
                if (entry != null && clusterId.equals(entry.optString("id", null)) && !entry.optString("name", "").isEmpty()) {
                    return entry.getString("name");
                }
            }
        } catch (Exception ignored) {
            // fall through
        }
        String fromTitle = LiveIncident.clusterFromTitle(title);
        return fromTitle != null ? fromTitle : "Kubernanny";
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
