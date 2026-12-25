package app.safewatch.child.alert

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.telephony.SmsManager
import android.util.Log
import android.widget.Toast
import app.safewatch.child.R
import app.safewatch.child.data.AlertLog
import app.safewatch.child.data.Prefs
import app.safewatch.child.data.SmsStatus
import java.util.concurrent.atomic.AtomicInteger

/**
 * Sends a text message to the parent's number from the child's SIM.
 * The result is reported later by the network through [SmsResultReceiver]: an alert is only shown
 * as "Parent texted" once the message has actually left the phone.
 */
object SmsSender {
    const val ACTION_SENT = "app.safewatch.child.SMS_SENT"
    const val ACTION_DELIVERED = "app.safewatch.child.SMS_DELIVERED"
    const val EXTRA_RECORD = "record"
    const val EXTRA_TEST = "test"
    const val EXTRA_LAST = "last"
    private val requestCodes = AtomicInteger((System.currentTimeMillis() % 100_000).toInt())

    fun canSend(context: Context) =
        context.checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED

    /**
     * Hands the text to the phone's SMS service. Returns false if it could not even be queued.
     * [recordTime] identifies the alert in [AlertLog] whose status is updated; 0 for a test message.
     */
    fun send(context: Context, number: String, text: String, recordTime: Long = 0L): Boolean {
        if (!canSend(context) || number.isBlank()) return false
        return try {
            val sms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) context.getSystemService(SmsManager::class.java)
                      else @Suppress("DEPRECATION") SmsManager.getDefault()
            val parts = sms.divideMessage(text)
            val sent = ArrayList<PendingIntent>()
            val delivered = ArrayList<PendingIntent>()
            for (i in parts.indices) {
                val last = i == parts.size - 1
                sent += result(context, ACTION_SENT, recordTime, i, last)
                delivered += result(context, ACTION_DELIVERED, recordTime, i, last)
            }
            sms.sendMultipartTextMessage(number, null, parts, sent, delivered)
            true
        } catch (e: Exception) {
            Log.e("SafeWatch", "SMS failed", e)
            false
        }
    }

    private fun result(context: Context, action: String, recordTime: Long, part: Int, last: Boolean): PendingIntent {
        val requestCode = requestCodes.incrementAndGet()
        // A unique data URI gives each PendingIntent its own identity, so an older unfired one
        // with the same request code (e.g. from before a restart) is never reused.
        val intent = Intent(context, SmsResultReceiver::class.java).setAction(action)
            .setData(Uri.parse("safewatch://sms/$action/$recordTime/$part/$requestCode"))
            .putExtra(EXTRA_RECORD, recordTime).putExtra(EXTRA_TEST, recordTime == 0L).putExtra(EXTRA_LAST, last)
        return PendingIntent.getBroadcast(context, requestCode, intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT)
    }
}

/** Receives the network's answer for each SMS part and records it on the alert. */
class SmsResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val ok = resultCode == Activity.RESULT_OK
        val action = intent.action ?: return
        val record = intent.getLongExtra(SmsSender.EXTRA_RECORD, 0L)
        val last = intent.getBooleanExtra(SmsSender.EXTRA_LAST, true)

        if (intent.getBooleanExtra(SmsSender.EXTRA_TEST, false)) {
            if (action == SmsSender.ACTION_SENT && (last || !ok)) {
                val prefs = Prefs(context)
                Toast.makeText(context, if (ok) context.getString(R.string.test_sent, prefs.parentNumber)
                    else context.getString(R.string.test_failed), Toast.LENGTH_LONG).show()
            }
            return
        }

        val status = when {
            action == SmsSender.ACTION_SENT && !ok -> SmsStatus.Failed
            action == SmsSender.ACTION_SENT && last -> SmsStatus.Sent
            action == SmsSender.ACTION_DELIVERED && ok && last -> SmsStatus.Delivered
            else -> return
        }
        val prefs = Prefs(context)
        AlertLog(context) { prefs.retentionDays }.updateSms(record, status)
    }
}
