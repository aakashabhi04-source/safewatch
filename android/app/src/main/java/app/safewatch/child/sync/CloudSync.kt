package app.safewatch.child.sync

import android.content.Context
import android.util.Log
import app.safewatch.child.BuildConfig
import app.safewatch.child.SafeWatchApp
import app.safewatch.child.data.Prefs
import java.io.File

/**
 * Keeps this phone's link with the parent app and uploads flagged alerts, queueing them
 * while the phone is offline. Every method blocks on the network: call them on
 * [SafeWatchApp.syncWorker] only, which also keeps queue access in order.
 */
class CloudSync(context: Context) {

    private val context = context.applicationContext
    private val prefs = Prefs(context.applicationContext)
    private val queue = PendingQueue(File(context.applicationContext.filesDir, "pending_alerts.txt"))
    private val client = CloudClient(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_ANON_KEY)

    /** False when this build has no server configured. */
    val isEnabled: Boolean get() = client.isEnabled

    /** Links this phone using a code from the parent app. Returns the name the parent sees. */
    @Throws(CloudException::class)
    fun link(code: String, deviceName: String): String {
        val token = client.pairDevice(code, deviceName)
        queue.clear()
        val name = runCatching { client.deviceStatus(token) }.getOrNull()?.takeIf { it.isNotEmpty() } ?: deviceName
        prefs.setLink(token, name)
        pullSettings()
        SyncWorker.schedulePeriodic(context)
        return name
    }

    /** Forgets the link on this phone. The parent removes the phone from their app separately. */
    fun unlink() {
        prefs.clearLink()
        queue.clear()
        SyncWorker.cancelAll(context)
    }

    /**
     * Checks that the parent still has this phone and sends anything queued.
     * Returns false if the link was removed by the parent.
     */
    fun refresh(fromWorker: Boolean = false): Boolean {
        if (!isEnabled || !prefs.isLinked) return prefs.isLinked
        try {
            val name = client.deviceStatus(prefs.deviceToken)
            if (name.isEmpty()) { unlink(); return false }
            if (name != prefs.linkedName) prefs.linkedName = name
            pullSettings()
        } catch (e: CloudException) {
            Log.w(SafeWatchApp.TAG, "Link check failed: ${e.reason}")
            return prefs.isLinked // offline: keep the link and try again later
        }
        // The background worker retries by itself, so it must not queue another retry behind itself.
        flush(reschedule = !fromWorker)
        return prefs.isLinked
    }

    /** Uploads one flagged alert, or queues it if the server can't be reached. */
    fun upload(alert: AlertUpload) {
        if (!isEnabled || !prefs.isLinked) return
        val args = alert.toArgs()
        try {
            client.reportAlert(prefs.deviceToken, args)
            Log.i(SafeWatchApp.TAG, "Alert sent to parent app")
        } catch (e: CloudException) {
            onFailure(e)
            if (e.retryable) { queue.add(args); SyncWorker.scheduleRetry(context) }
            return
        }
        pullSettings() // one small request; keeps the parent's latest choices in use
        flush()
    }

    /** Sends queued alerts in order, stopping at the first one that can't be sent yet. */
    fun flush(reschedule: Boolean = true) {
        if (!isEnabled || !prefs.isLinked) return
        val items = queue.items()
        if (items.isEmpty()) return
        val done = ArrayList<String>(items.size)
        try {
            for (item in items) {
                try {
                    client.reportAlert(prefs.deviceToken, item)
                } catch (e: CloudException) {
                    if (e.reason != CloudException.Reason.Rejected) throw e
                    Log.w(SafeWatchApp.TAG, "Queued alert refused by server, dropped")
                }
                done += item
            }
        } catch (e: CloudException) {
            onFailure(e)
        } finally {
            queue.remove(done)
        }
        if (reschedule && prefs.isLinked && queue.items().isNotEmpty()) SyncWorker.scheduleRetry(context)
        if (done.isNotEmpty()) Log.i(SafeWatchApp.TAG, "Sent ${done.size} queued alert(s) to parent app")
    }

    /** True when alerts are still waiting to be sent. */
    val hasPending: Boolean get() = queue.items().isNotEmpty()

    /**
     * Uses the threshold and retention the parent chose in the parent app, so both apps
     * flag the same messages and keep alerts for the same time.
     */
    private fun pullSettings() {
        val s = try { client.deviceSettings(prefs.deviceToken) } catch (e: CloudException) { return } ?: return
        val threshold = s.threshold.coerceIn(0.5, 0.99)
        val retention = s.retentionDays.coerceIn(1, 365)
        if (kotlin.math.abs(prefs.threshold - threshold) > 1e-6) prefs.threshold = threshold
        if (prefs.retentionDays != retention) prefs.retentionDays = retention
    }

    private fun onFailure(e: CloudException) {
        Log.w(SafeWatchApp.TAG, "Alert upload failed: ${e.reason}")
        if (e.reason == CloudException.Reason.UnknownDevice) unlink() // removed in the parent app
    }
}
