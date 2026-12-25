package app.safewatch.child.data

import android.content.Context
import app.safewatch.engine.Priority
import java.security.MessageDigest
import java.security.SecureRandom

/** Parent-controlled settings, stored privately on the child's phone. */
class Prefs(context: Context) {
    private val sp = context.getSharedPreferences("safewatch", Context.MODE_PRIVATE)

    var parentNumber: String
        get() = sp.getString("parent_number", "") ?: ""
        set(v) = sp.edit().putString("parent_number", v.trim()).apply()

    var childName: String
        get() = sp.getString("child_name", "") ?: ""
        set(v) = sp.edit().putString("child_name", v.trim()).apply()

    /** Lowest priority that triggers an SMS. */
    var minPriority: Priority
        get() = Priority.valueOf(sp.getString("min_priority", Priority.Medium.name)!!)
        set(v) = sp.edit().putString("min_priority", v.name).apply()

    var threshold: Double
        get() = sp.getFloat("threshold", 0.74f).toDouble()
        set(v) = sp.edit().putFloat("threshold", v.toFloat()).apply()

    /** When monitoring started; notifications posted earlier (old messages reposted after install) are ignored. */
    var monitorSince: Long
        get() = sp.getLong("monitor_since", 0L)
        set(v) = sp.edit().putLong("monitor_since", v).apply()

    var retentionDays: Int
        get() = sp.getInt("retention_days", 30)
        set(v) = sp.edit().putInt("retention_days", v).apply()

    /** When a chat message notification was last checked; shows on the status screen that the listener is alive. */
    val lastMessageChecked: Long get() = sp.getLong("last_checked", 0L)

    /** Saves the current time as [lastMessageChecked], at most once a minute. */
    fun noteMessageChecked(now: Long = System.currentTimeMillis()) {
        val last = lastMessageChecked
        if (now - last >= 60_000L || now < last) sp.edit().putLong("last_checked", now).apply()
    }

    /** Whether the app has asked for [permission] before (Android gives no direct way to tell). */
    fun wasAsked(permission: String): Boolean = sp.getBoolean("asked_$permission", false)

    fun markAsked(permission: String) {
        if (!wasAsked(permission)) sp.edit().putBoolean("asked_$permission", true).apply()
    }

    val isConfigured: Boolean get() = parentNumber.isNotEmpty() && sp.contains("pin_hash")

    /** Token from linking with the parent app. Secret: never log or display it. */
    val deviceToken: String get() = sp.getString("device_token", "") ?: ""

    /** The name the parent app knows this phone by. */
    var linkedName: String
        get() = sp.getString("linked_name", "") ?: ""
        set(v) = sp.edit().putString("linked_name", v.trim()).apply()

    val isLinked: Boolean get() = deviceToken.isNotEmpty()

    fun setLink(token: String, name: String) {
        sp.edit().putString("device_token", token).putString("linked_name", name.trim()).apply()
    }

    fun clearLink() {
        sp.edit().remove("device_token").remove("linked_name").apply()
    }

    fun setPin(pin: String) {
        val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }.toHex()
        sp.edit().putString("pin_salt", salt).putString("pin_hash", hash(pin, salt)).apply()
    }

    fun checkPin(pin: String): Boolean {
        val salt = sp.getString("pin_salt", null) ?: return false
        return MessageDigest.isEqual(hash(pin, salt).toByteArray(), (sp.getString("pin_hash", "") ?: "").toByteArray())
    }

    private fun hash(pin: String, salt: String) =
        MessageDigest.getInstance("SHA-256").digest("$salt:$pin".toByteArray()).toHex()

    private fun ByteArray.toHex() = joinToString("") { "%02x".format(it) }
}
