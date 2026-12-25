package app.safewatch.child.data

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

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
)

/** What happened to the text message for an alert. */
enum class SmsStatus {
    /** No text was due (below the minimum level, a repeat, or the hourly limit). */
    NotSent,
    /** Handed to the phone; waiting for the network. */
    Sending,
    /** Left the phone. */
    Sent,
    /** The parent's phone confirmed it (not every network reports this). */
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
 */
class AlertLog(context: Context, private val retentionDays: () -> Int) {
    private val file = File(context.filesDir, "alerts.json")

    @Synchronized
    fun all(): List<AlertRecord> = purge(read())

    @Synchronized
    fun add(r: AlertRecord) {
        write(purge(read()) + r.copy(excerpt = r.excerpt.take(EXCERPT_MAX)))
    }

    /** Records the network's answer for the alert logged at [time]. A failure is never overwritten. */
    @Synchronized
    fun updateSms(time: Long, status: SmsStatus) {
        val list = read()
        val updated = list.map { r ->
            if (r.time != time || r.sms == SmsStatus.Failed) r
            else if (status == SmsStatus.Delivered && r.sms != SmsStatus.Sent && r.sms != SmsStatus.Sending) r
            else r.copy(sms = status)
        }
        if (updated != list) write(updated)
    }

    @Synchronized
    fun clear() { file.delete() }

    private fun purge(list: List<AlertRecord>): List<AlertRecord> {
        val cutoff = System.currentTimeMillis() - retentionDays() * 86_400_000L
        val kept = list.filter { it.time >= cutoff }
        if (kept.size != list.size) write(kept)
        return kept
    }

    private fun read(): List<AlertRecord> = runCatching {
        val arr = JSONArray(file.readText())
        List(arr.length()) { i ->
            val o = arr.getJSONObject(i)
            val rs = o.getJSONArray("reasons")
            AlertRecord(o.getLong("time"), o.getString("app"), o.getString("sender"), o.getString("excerpt"),
                o.getString("category"), o.getString("priority"), o.getDouble("score"),
                List(rs.length()) { rs.getString(it) },
                // older records only have "smsSent"
                if (o.has("sms")) SmsStatus.parse(o.optString("sms"))
                else if (o.optBoolean("smsSent")) SmsStatus.Sent else SmsStatus.NotSent)
        }
    }.getOrDefault(emptyList())

    private fun write(list: List<AlertRecord>) {
        val arr = JSONArray()
        list.takeLast(MAX_RECORDS).forEach { r ->
            arr.put(JSONObject().put("time", r.time).put("app", r.app).put("sender", r.sender).put("excerpt", r.excerpt)
                .put("category", r.category).put("priority", r.priority).put("score", r.score)
                .put("reasons", JSONArray(r.reasons)).put("sms", r.sms.name))
        }
        val tmp = File(file.parentFile, "alerts.json.tmp")
        tmp.writeText(arr.toString())
        tmp.renameTo(file)
    }

    companion object {
        const val EXCERPT_MAX = 280
        const val MAX_RECORDS = 500
    }
}
