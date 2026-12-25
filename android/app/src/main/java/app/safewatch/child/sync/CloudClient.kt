package app.safewatch.child.sync

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * Calls the parent app's database functions (Supabase PostgREST RPC) with the public anon key.
 * The child phone is identified only by its device token; it never holds a parent password.
 * All calls block, so run them off the main thread.
 */
class CloudClient(baseUrl: String, private val anonKey: String) {

    private val base = baseUrl.trim().trimEnd('/')

    /** False when this build has no server configured; the app then works with SMS only. */
    val isEnabled: Boolean get() = base.isNotEmpty() && anonKey.isNotEmpty()

    /** Exchanges a pairing code from the parent app (8 characters, no dash) for a device token. */
    fun pairDevice(code: String, deviceName: String): String {
        val token = text(call("pair_device", Json.obj(
            "p_code" to Json.quote(code.trim()),
            "p_device_name" to Json.quote(deviceName.trim()),
        )))
        // The server answers a wrong or expired code with an empty token.
        if (token.isEmpty()) throw CloudException(CloudException.Reason.InvalidCode, "invalid or expired code")
        return token
    }

    /** Uploads one flagged message. [args] comes from [AlertUpload.toArgs]. */
    fun reportAlert(token: String, args: String) {
        call("report_alert", Json.withField("p_token", token, args))
    }

    /** The name the parent gave this phone, or "" if the parent removed it. */
    fun deviceStatus(token: String): String =
        text(call("device_status", Json.obj("p_token" to Json.quote(token))))

    /** The parent's detection settings, or null if the server doesn't know this phone. */
    fun deviceSettings(token: String): DeviceSettings? {
        val body = call("device_settings", Json.obj("p_token" to Json.quote(token))).trim()
        if (body.isEmpty() || body == "null") return null
        val o = runCatching { JSONObject(body) }.getOrNull() ?: return null
        return DeviceSettings(o.optDouble("threshold", 0.74), o.optInt("retention_days", 30))
    }

    private fun text(body: String): String = Json.unquote(body) ?: body.trim()

    private fun call(function: String, body: String): String {
        check(isEnabled) { "online sync is not configured" }
        val conn = try {
            (URL("$base/rest/v1/rpc/$function").openConnection() as HttpURLConnection)
        } catch (e: IOException) {
            throw CloudException(CloudException.Reason.Offline, e.javaClass.simpleName)
        }
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = TIMEOUT_MS
            conn.readTimeout = TIMEOUT_MS
            conn.useCaches = false
            conn.doOutput = true
            conn.setRequestProperty("apikey", anonKey)
            // Legacy anon keys are JWTs and go in both headers; new publishable keys (sb_publishable_…) only in apikey.
            if (anonKey.startsWith("eyJ")) conn.setRequestProperty("Authorization", "Bearer $anonKey")
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            conn.setRequestProperty("Accept", "application/json")
            val bytes = body.toByteArray(Charsets.UTF_8)
            conn.setFixedLengthStreamingMode(bytes.size)
            conn.outputStream.use { it.write(bytes) }

            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val response = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (status in 200..299) return response
            throw error(status, response)
        } catch (e: CloudException) {
            throw e
        } catch (e: IOException) {
            throw CloudException(CloudException.Reason.Offline, e.javaClass.simpleName)
        } finally {
            conn.disconnect()
        }
    }

    private fun error(status: Int, response: String): CloudException {
        val message = runCatching { JSONObject(response).optString("message") }.getOrNull().orEmpty()
        val reason = when {
            message.contains("invalid or expired code", ignoreCase = true) -> CloudException.Reason.InvalidCode
            message.contains("unknown device", ignoreCase = true) -> CloudException.Reason.UnknownDevice
            message.contains("too many attempts", ignoreCase = true) -> CloudException.Reason.TooManyAttempts
            // Refused on purpose by the server (over its alert limit, or invalid data); repeating won't help.
            message.contains("rate limited", ignoreCase = true) -> CloudException.Reason.Rejected
            message.contains("bad input", ignoreCase = true) -> CloudException.Reason.Rejected
            // The request itself was refused (bad data); sending it again won't help.
            status == 400 || status == 409 || status == 413 || status == 422 -> CloudException.Reason.Rejected
            // Anything else (5xx, HTTP 429, a misconfigured server) may recover later.
            else -> CloudException.Reason.Server
        }
        return CloudException(reason, "HTTP $status ${message.take(200)}".trim())
    }

    companion object { private const val TIMEOUT_MS = 15_000 }
}

/** Settings chosen by the parent in the parent app. */
data class DeviceSettings(val threshold: Double, val retentionDays: Int)

/** A failed call. The message never contains the device token. */
class CloudException(val reason: Reason, message: String) : Exception(message) {
    enum class Reason { Offline, InvalidCode, TooManyAttempts, UnknownDevice, Rejected, Server }

    /** True when trying again later may work (no connection, or a temporary server problem). */
    val retryable: Boolean get() = reason == Reason.Offline || reason == Reason.Server
}
