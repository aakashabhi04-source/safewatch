package app.safewatch.child.monitor

import android.app.Notification
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationCompat
import app.safewatch.child.BuildConfig

/** One incoming chat message, read from a notification. */
/** [time] is when the message itself was sent, which stays the same when an app reposts its notification. */
data class IncomingMessage(val app: String, val sender: String, val text: String, val time: Long)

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

    /**
     * Debug builds only: lets a tester fake a chat message from adb, because adb notifications
     * always come from com.android.shell. The title names the app and sender:
     *   adb shell cmd notification post -t "whatsapp:Ravi" test1 "you are such a loser"
     * Accepted app names: whatsapp, instagram, sms.
     */
    fun simulated(sbn: StatusBarNotification): IncomingMessage? {
        if (!BuildConfig.DEBUG || sbn.packageName != "com.android.shell") return null
        val extras = sbn.notification?.extras ?: return null
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: return null
        val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))
            ?.toString()?.trim().orEmpty()
        val m = Regex("""^(whatsapp|instagram|sms):(.*)$""", RegexOption.IGNORE_CASE).find(title) ?: return null
        val app = when (m.groupValues[1].lowercase()) { "whatsapp" -> "WhatsApp"; "instagram" -> "Instagram"; else -> "Messages" }
        return if (text.isEmpty()) null else IncomingMessage(app, m.groupValues[2].trim(), clean(text), sbn.postTime)
    }

    /** How many of the newest messages in one chat notification are read. */
    private const val MAX_MESSAGES = 5

    /**
     * The messages in a notification, oldest first. A chat notification can hold several messages
     * (someone sends two quickly), so each one is returned and checked on its own, never glued
     * together. Messages already checked are skipped later by the alert policy.
     */
    fun extract(sbn: StatusBarNotification, appName: String): List<IncomingMessage> {
        val n = sbn.notification ?: return emptyList()
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return emptyList()
        if (n.flags and Notification.FLAG_ONGOING_EVENT != 0) return emptyList()

        // Chat apps use MessagingStyle: take the newest messages that someone else sent.
        NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n)?.let { style ->
            val out = style.messages
                .filter { it.person != null && it.text != null }
                .takeLast(MAX_MESSAGES)
                .mapNotNull { msg ->
                    val text = clean(msg.text.toString())
                    if (text.isEmpty() || SUMMARY.matches(text)) return@mapNotNull null
                    val sender = msg.person?.name?.toString() ?: style.conversationTitle?.toString() ?: ""
                    IncomingMessage(appName, sender, text, msg.timestamp.takeIf { it > 0 } ?: messageTime(sbn))
                }
            if (out.isNotEmpty()) return out
        }

        val extras = n.extras ?: return emptyList()
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
        // Inbox-style notifications list one message per line.
        val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
            ?.map { clean(it.toString()) }?.filter { it.isNotEmpty() && !SUMMARY.matches(it) }
        if (!lines.isNullOrEmpty()) {
            return lines.takeLast(MAX_MESSAGES).map { IncomingMessage(appName, title, it, messageTime(sbn)) }
        }
        val text = clean((extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))
            ?.toString().orEmpty())
        if (text.isEmpty() || SUMMARY.matches(text)) return emptyList()
        return listOf(IncomingMessage(appName, title, text, messageTime(sbn)))
    }

    private val LINE_BREAKS = Regex("""[\r\n\u0085\u2028\u2029]+""")
    private val CONTROL = Regex("""[\p{Cc}\p{Cf}&&[^\n]]+""")
    private val SPACES = Regex("""[ \t\u00A0\u2000-\u200A\u202F\u205F\u3000]+""")

    /**
     * Normalises message text: every kind of line break becomes a newline, and invisible
     * characters become spaces, so words on separate lines are never run together.
     */
    fun clean(raw: String): String =
        raw.replace(LINE_BREAKS, "\n").replace(CONTROL, " ").replace(SPACES, " ")
            .lines().joinToString("\n") { it.trim() }.trim()

    /** The time the app put on the notification (the message time), or when it was posted. */
    private fun messageTime(sbn: StatusBarNotification): Long =
        sbn.notification?.`when`?.takeIf { it > 0 } ?: sbn.postTime
}
