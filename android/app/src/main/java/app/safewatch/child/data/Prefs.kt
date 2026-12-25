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

    var retentionDays: Int
        get() = sp.getInt("retention_days", 30)
        set(v) = sp.edit().putInt("retention_days", v).apply()

    val isConfigured: Boolean get() = parentNumber.isNotEmpty() && sp.contains("pin_hash")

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
