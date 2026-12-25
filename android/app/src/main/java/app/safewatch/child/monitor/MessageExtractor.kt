package app.safewatch.child.monitor

import android.app.Notification
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationCompat

/** One incoming chat message, read from a notification. */
data class IncomingMessage(val app: String, val sender: String, val text: String)

/** Turns WhatsApp, Instagram and SMS notifications into [IncomingMessage]s. */
object MessageExtractor {

    /** Package name to the name shown to parents. */
    val APPS = linkedMapOf(
        "com.whatsapp" to "WhatsApp",
        "com.whatsapp.w4b" to "WhatsApp Business",
        "com.instagram.android" to "Instagram",
        "com.instagram.lite" to "Instagram Lite",
        "com.google.android.apps.messaging" to "Messages",
        "com.samsung.android.messaging" to "Messages",
        "com.android.mms" to "Messages",
        "com.oneplus.mms" to "Messages",
        "com.miui.mms" to "Messages",
    )

    // Summary lines such as "5 new messages" or "3 messages from 2 chats" carry no message text.
    private val SUMMARY = Regex("""^\d+\s+(new\s+)?messages?(\s+from\s+\d+\s+chats?)?$""", RegexOption.IGNORE_CASE)

    fun appName(pkg: String, defaultSmsPackage: String?): String? =
        APPS[pkg] ?: if (pkg == defaultSmsPackage) "Messages" else null

    fun extract(sbn: StatusBarNotification, appName: String): IncomingMessage? {
        val n = sbn.notification ?: return null
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return null
        if (n.flags and Notification.FLAG_ONGOING_EVENT != 0) return null

        // Chat apps use MessagingStyle: take the newest message that someone else sent.
        NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n)?.let { style ->
            val msg = style.messages.lastOrNull { it.person != null && it.text != null } ?: return@let
            val text = msg.text.toString().trim()
            val sender = msg.person?.name?.toString() ?: style.conversationTitle?.toString() ?: ""
            if (text.isNotEmpty() && !SUMMARY.matches(text)) return IncomingMessage(appName, sender, text)
        }

        val extras = n.extras ?: return null
        val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))
            ?.toString()?.trim().orEmpty()
        if (text.isEmpty() || SUMMARY.matches(text)) return null
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
        return IncomingMessage(appName, title, text)
    }
}
