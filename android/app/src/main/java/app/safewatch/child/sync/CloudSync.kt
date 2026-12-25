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
        return name
    }

    /** Forgets the link on this phone. The parent removes the phone from their app separately. */
    fun unlink() {
        prefs.clearLink()
        queue.clear()
    }

    /**
     * Checks that the parent still has this phone and sends anything queued.
     * Returns false if the link was removed by the parent.
     */
    fun refresh(): Boolean {
        if (!isEnabled || !prefs.isLinked) return prefs.isLinked
        try {
            val name = client.deviceStatus(prefs.deviceToken)
            if (name.isEmpty()) { unlink(); return false }
            if (name != prefs.linkedName) prefs.linkedName = name
        } catch (e: CloudException) {
            Log.w(SafeWatchApp.TAG, "Link check failed: ${e.reason}")
            return prefs.isLinked // offline: keep the link and try again later
        }
        flush()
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
            if (e.retryable) queue.add(args)
            return
        }
        flush()
    }

    /** Sends queued alerts in order, stopping at the first one that can't be sent yet. */
    fun flush() {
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
        if (done.isNotEmpty()) Log.i(SafeWatchApp.TAG, "Sent ${done.size} queued alert(s) to parent app")
    }

    private fun onFailure(e: CloudException) {
        Log.w(SafeWatchApp.TAG, "Alert upload failed: ${e.reason}")
        if (e.reason == CloudException.Reason.UnknownDevice) unlink() // removed in the parent app
    }
}
