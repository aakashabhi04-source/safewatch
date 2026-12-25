package app.safewatch.child.alert

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.SmsManager
import android.util.Log

/** Sends a text message to the parent's number from the child's SIM. */
object SmsSender {
    fun canSend(context: Context) =
        context.checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED

    fun send(context: Context, number: String, text: String): Boolean {
        if (!canSend(context) || number.isBlank()) return false
        return try {
            val sms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) context.getSystemService(SmsManager::class.java)
                      else @Suppress("DEPRECATION") SmsManager.getDefault()
            sms.sendMultipartTextMessage(number, null, sms.divideMessage(text), null, null)
            true
        } catch (e: Exception) {
            Log.e("SafeWatch", "SMS failed", e)
            false
        }
    }
}
