package app.safewatch.child.sync

import java.time.Instant

/**
 * One flagged message as sent to the parent app. Built only for flagged messages;
 * safe messages never reach this class.
 */
data class AlertUpload(
    val excerpt: String,
    /** Category key from the detector, e.g. "harassment" or "identity_age". */
    val category: String,
    val score: Double,
    /** "High", "Medium" or "Low". */
    val priority: String,
    val reasons: List<String>,
    /** "model" or "rule". */
    val source: String,
    val app: String,
    val sender: String,
    val createdAt: Long,
) {
    /** Arguments of report_alert, without the device token (added when sending). */
    fun toArgs(): String = Json.obj(
        "p_excerpt" to Json.quote(excerpt.take(EXCERPT_MAX)),
        "p_category" to Json.quote(category),
        "p_score" to Json.number(score.coerceIn(0.0, 1.0)),
        "p_priority" to Json.quote(priority),
        "p_reasons" to Json.array(reasons.take(MAX_REASONS)),
        "p_source" to Json.quote(source),
        "p_app" to Json.quote(app.take(40)),
        "p_sender" to Json.quote(sender.take(80)),
        "p_created_at" to Json.quote(Instant.ofEpochMilli(createdAt).toString()),
    )

    companion object {
        const val EXCERPT_MAX = 280
        const val MAX_REASONS = 5
    }
}
