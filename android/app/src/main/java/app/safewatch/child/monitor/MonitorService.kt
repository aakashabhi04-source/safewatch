package app.safewatch.child.monitor

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.text.format.DateFormat
import android.util.Log
import androidx.core.app.NotificationCompat
import app.safewatch.child.R
import app.safewatch.child.SafeWatchApp
import app.safewatch.child.alert.AlertPolicy
import app.safewatch.child.alert.SmsSender
import app.safewatch.child.data.AlertLog
import app.safewatch.child.data.AlertRecord
import app.safewatch.child.data.Prefs
import app.safewatch.child.ui.MainActivity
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
        showActiveNotification()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        if (!prefs.isConfigured) return
        val appName = MessageExtractor.appName(sbn.packageName, defaultSms) ?: return
        val msg = MessageExtractor.extract(sbn, appName) ?: return
        if (!policy.isNew(msg.app, msg.sender, msg.text)) return
        app.worker.execute { check(msg) }
    }

    private fun check(msg: IncomingMessage) {
        val result = try { app.model().analyse(msg.text, prefs.threshold) } catch (e: Exception) {
            Log.e(SafeWatchApp.TAG, "Detection failed", e); return
        }
        if (!result.flagged) return // never stored, never sent

        val priority = result.priority!!
        val decision = policy.decide(priority, prefs.minPriority, msg.sender, result.category)
        var sent = false
        if (decision == AlertPolicy.Decision.Send) {
            val time = DateFormat.getTimeFormat(this).format(Date())
            sent = SmsSender.send(this, prefs.parentNumber, AlertPolicy.smsText(
                prefs.childName, msg.app, msg.sender, result.categoryLabel, priority, msg.text, time))
        }
        log.add(AlertRecord(System.currentTimeMillis(), msg.app, msg.sender, msg.text, result.categoryLabel,
            priority.name, result.score, result.reasons, sent))
        Log.i(SafeWatchApp.TAG, "Flagged ${result.category} ($priority) from ${msg.app}: $decision, sms=$sent")
    }

    /** A visible, low-key notice so the phone's user always knows SafeWatch is on. */
    private fun showActiveNotification() {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.channel_status),
            NotificationManager.IMPORTANCE_MIN))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_shield)
            .setContentTitle(getString(R.string.active_title))
            .setContentText(getString(R.string.active_text))
            .setOngoing(true)
            .setContentIntent(open)
            .build()
        runCatching { nm.notify(ACTIVE_ID, n) }
    }

    companion object {
        private const val CHANNEL = "status"
        private const val ACTIVE_ID = 1
        /** Shared across service restarts so repeats and the hourly cap still apply. */
        val policy = AlertPolicy()
    }
}
