package app.safewatch.child.monitor

import android.content.ComponentName
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.text.format.DateFormat
import android.util.Log
import app.safewatch.child.SafeWatchApp
import app.safewatch.child.alert.AlertPolicy
import app.safewatch.child.alert.SmsSender
import app.safewatch.child.data.AlertLog
import app.safewatch.child.data.AlertRecord
import app.safewatch.child.data.Prefs
import app.safewatch.child.data.SmsStatus
import app.safewatch.child.sync.AlertUpload
import java.util.Date

/**
 * Reads new WhatsApp, Instagram and SMS notifications, checks each message on the phone,
 * and texts the parent only when one is flagged. Safe messages are dropped immediately.
 */
class MonitorService : NotificationListenerService() {

    private val app get() = application as SafeWatchApp
    private lateinit var prefs: Prefs
    private lateinit var log: AlertLog
    private var defaultSms: String? = null

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
        log = AlertLog(this) { prefs.retentionDays }
    }

    override fun onListenerConnected() {
        defaultSms = Telephony.Sms.getDefaultSmsPackage(this)
        if (prefs.isConfigured && prefs.monitorSince == 0L) prefs.monitorSince = System.currentTimeMillis()
        ActiveNotice.show(this)
    }

    /** The system can drop the connection (e.g. after an update or under memory pressure); ask to be bound again. */
    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        runCatching { NotificationListenerService.requestRebind(ComponentName(this, MonitorService::class.java)) }
            .onFailure { Log.w(SafeWatchApp.TAG, "Rebind request failed", it) }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        if (!prefs.isConfigured) return
        if (prefs.monitorSince == 0L) prefs.monitorSince = System.currentTimeMillis()
        val all = MessageExtractor.simulated(sbn)?.let { listOf(it) } ?: run {
            val appName = MessageExtractor.appName(sbn.packageName, defaultSms) ?: return
            MessageExtractor.extract(sbn, appName)
        }
        // Old messages that were already on the phone before SafeWatch was set up are not alerted on.
        // Uses the message's own time: apps give reposted notifications a new post time.
        val msgs = all.filter { it.time >= prefs.monitorSince - GRACE_MS }
        if (msgs.isEmpty()) return
        prefs.noteMessageChecked()
        // Off the main thread: the first call loads the saved policy from disk.
        app.worker.execute {
            for (msg in msgs) {
                if (policy(this).isNew(msg.app, msg.sender, msg.text)) check(msg)
            }
        }
    }

    private fun check(msg: IncomingMessage) {
        val result = try { app.model().analyse(msg.text, prefs.threshold) } catch (e: Exception) {
            Log.e(SafeWatchApp.TAG, "Detection failed", e); return
        }
        if (!result.flagged) return // never stored, never sent
        policy(this).remember(msg.app, msg.sender, msg.text)

        val priority = result.priority!!
        val decision = policy(this).decide(priority, prefs.minPriority, msg.sender, result.category)
        val textParent = decision == AlertPolicy.Decision.Send
        // Log first, so the SMS result (which arrives later) has a record to update.
        val now = System.currentTimeMillis()
        log.add(AlertRecord(now, msg.app, msg.sender, msg.text, result.categoryLabel,
            priority.name, result.score, result.reasons, if (textParent) SmsStatus.Sending else SmsStatus.NotSent,
            if (textParent) "" else decision.name))
        if (textParent) {
            val time = DateFormat.getTimeFormat(this).format(Date(now))
            val queued = SmsSender.send(this, prefs.parentNumber, AlertPolicy.smsText(
                prefs.childName, msg.app, msg.sender, result.categoryLabel, priority, msg.text, time), now)
            if (!queued) log.updateSms(now, SmsStatus.Failed)
        }
        Log.i(SafeWatchApp.TAG, "Flagged ${result.category} ($priority) from ${msg.app}: $decision")

        // Linked to the parent app: send the flagged alert there too (queued if offline).
        if (prefs.isLinked && app.sync.isEnabled) {
            val upload = AlertUpload(msg.text, result.category, result.score, priority.name, result.reasons,
                result.source, msg.app, msg.sender, now)
            app.syncWorker.execute { app.sync.upload(upload) }
        }
    }

    companion object {
        /** Allows for clock differences between the sender, the server and this phone. */
        private const val GRACE_MS = 2 * 60_000L
        private var shared: AlertPolicy? = null

        /** One policy per process, restored from disk so restarts and reboots don't repeat alerts. */
        @Synchronized
        fun policy(context: android.content.Context): AlertPolicy = shared ?: run {
            val file = java.io.File(context.filesDir, "alert_policy.txt")
            AlertPolicy(restored = runCatching { file.readText() }.getOrNull(),
                save = { text -> runCatching { file.writeText(text) } }).also { shared = it }
        }
    }
}
