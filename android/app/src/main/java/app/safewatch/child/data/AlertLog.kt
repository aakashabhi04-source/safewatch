package app.safewatch.child.data

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.UUID

data class AlertRecord(
    val time: Long,
    val app: String,
    val sender: String,
    val excerpt: String,
    val category: String,
    val priority: String,
    val score: Double,
    val reasons: List<String>,
    val sms: SmsStatus,
    /** Why no text was sent, as an [app.safewatch.child.alert.AlertPolicy.Decision] name; "" if one was due. */
    val note: String = "",
)

/** What happened to the text message for an alert. */
enum class SmsStatus {
    /** No text was due (below the minimum level, a repeat, or the hourly limit). */
    NotSent,
    /** Handed to the phone; waiting for the network. */
    Sending,
    /** Left the phone. */
    Sent,
    /** The network sent back a delivery report (not every network does; it may also report a failure). */
    Delivered,
    /** The network refused it (no signal, no credit, no SIM...). */
    Failed;

    companion object {
        fun parse(name: String?) = values().firstOrNull { it.name == name } ?: NotSent
    }
}

/**
 * Flagged messages only, as an excerpt of at most 280 characters, deleted after the
 * retention period. Safe messages are never written anywhere.
 *
 * The service, the SMS result receiver and the app screen each create their own instance;
 * all of them share one lock, so their read-modify-write cycles never interleave.
 */
class AlertLog(context: Context, private val retentionDays: () -> Int) {
    private val file = File(context.filesDir, FILE_NAME)

    fun all(): List<AlertRecord> = synchronized(LOCK) { purge(read()) }

    fun add(r: AlertRecord) {
        synchronized(LOCK) { write(purge(read()) + r.copy(excerpt = r.excerpt.take(EXCERPT_MAX))) }
    }

    /** Records the network's answer for the alert logged at [time]. A failure is never overwritten. */
    fun updateSms(time: Long, status: SmsStatus) {
        synchronized(LOCK) {
            val list = read()
            val updated = list.map { r ->
                if (r.time != time || r.sms == SmsStatus.Failed) r
                else if (status == SmsStatus.Delivered && r.sms != SmsStatus.Sent && r.sms != SmsStatus.Sending) r
                else r.copy(sms = status)
            }
            if (updated == list) return
            write(updated)
        }
    }

    fun clear() {
        synchronized(LOCK) { file.delete() }
    }

    private fun purge(list: List<AlertRecord>): List<AlertRecord> {
        val cutoff = System.currentTimeMillis() - retentionDays() * 86_400_000L
        val kept = list.filter { it.time >= cutoff }
        if (kept.size != list.size) write(kept)
        return kept
    }

    private fun read(): List<AlertRecord> {
        if (!file.exists()) return emptyList()
        val text = try { file.readText() } catch (e: IOException) {
            // Unreadable right now: report nothing, and leave the file alone.
            Log.w(TAG, "Alert log unreadable", e); return emptyList()
        }
        if (text.isBlank()) return emptyList()
        return try {
            val arr = JSONArray(text)
            List(arr.length()) { i ->
                val o = arr.getJSONObject(i)
                val rs = o.getJSONArray("reasons")
                AlertRecord(o.getLong("time"), o.getString("app"), o.getString("sender"), o.getString("excerpt"),
                    o.getString("category"), o.getString("priority"), o.getDouble("score"),
                    List(rs.length()) { rs.getString(it) },
                    // older records only have "smsSent"
                    if (o.has("sms")) SmsStatus.parse(o.optString("sms"))
                    else if (o.optBoolean("smsSent")) SmsStatus.Sent else SmsStatus.NotSent,
                    o.optString("note", ""))
            }
        } catch (e: JSONException) {
            // Damaged file: keep a copy for inspection and start a new log, instead of failing forever.
            Log.w(TAG, "Alert log damaged, starting a new one", e)
            if (!file.renameTo(File(file.parentFile, "$FILE_NAME.bad"))) Log.w(TAG, "Damaged alert log not moved")
            emptyList()
        }
    }

    private fun write(list: List<AlertRecord>) {
        val arr = JSONArray()
        list.takeLast(MAX_RECORDS).forEach { r ->
            val o = JSONObject().put("time", r.time).put("app", r.app).put("sender", r.sender).put("excerpt", r.excerpt)
                .put("category", r.category).put("priority", r.priority).put("score", r.score)
                .put("reasons", JSONArray(r.reasons)).put("sms", r.sms.name)
            if (r.note.isNotEmpty()) o.put("note", r.note)
            arr.put(o)
        }
        // A fresh temporary file per write, renamed over the log in one step.
        val tmp = File(file.parentFile, "$FILE_NAME.${UUID.randomUUID()}.tmp")
        try {
            tmp.writeText(arr.toString())
            if (!tmp.renameTo(file)) Log.w(TAG, "Alert log not saved")
        } catch (e: IOException) {
            Log.w(TAG, "Alert log not saved", e)
        } finally {
            if (tmp.exists()) tmp.delete()
        }
    }

    companion object {
        const val EXCERPT_MAX = 280
        const val MAX_RECORDS = 500
        private const val FILE_NAME = "alerts.json"
        private const val TAG = "SafeWatch"
        /** One lock for every instance in the process. */
        private val LOCK = Any()
    }
}
