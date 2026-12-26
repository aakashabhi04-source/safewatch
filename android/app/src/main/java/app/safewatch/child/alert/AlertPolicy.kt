package app.safewatch.child.alert

import app.safewatch.engine.Priority

/**
 * Decides which flagged messages become an SMS to the parent.
 * Pure logic (no Android classes) so it is covered by unit tests.
 *
 * A message counts as already seen for [seenWindowMs] (default 24 hours), so the same words from
 * the same sender on a later day alert again.
 *
 * Every message is remembered in memory only. Only flagged messages ([remember]), texts sent in
 * the last hour and recent alerts per sender are saved through [save] and restored from
 * [restored], so a reboot or a service restart that reposts old notifications does not text the
 * parent again, and nothing about safe messages is ever written to disk.
 */
class AlertPolicy(
    private val maxPerHour: Int = 6,
    private val repeatWindowMs: Long = 10 * 60_000L,
    private val seenWindowMs: Long = 24 * HOUR,
    private val clock: () -> Long = System::currentTimeMillis,
    restored: String? = null,
    private val save: (String) -> Unit = {},
) {
    private val sent = ArrayDeque<Long>()
    private val recent = LinkedHashMap<String, Long>()
    /** message hash -> when it was first seen, oldest first; in memory only */
    private val seen = LinkedHashMap<Int, Long>()
    /** hashes of flagged messages -> when first seen; these are saved */
    private val flagged = LinkedHashMap<Int, Long>()

    init { restored?.let(::restore) }

    /** Chat apps repost the same notification many times (and again after a reboot); true only the first time. */
    @Synchronized
    fun isNew(app: String, sender: String, text: String): Boolean {
        val now = clock()
        val key = key(app, sender, text)
        prune(now)
        if (seen.containsKey(key) || flagged.containsKey(key)) return false
        seen[key] = now
        while (seen.size > MAX_SEEN) seen.remove(seen.keys.first())
        return true
    }

    /** Saves a flagged message as seen, so it is not alerted on again after a restart. */
    @Synchronized
    fun remember(app: String, sender: String, text: String) {
        val now = clock()
        val key = key(app, sender, text)
        prune(now)
        if (flagged.containsKey(key)) return
        flagged[key] = seen[key] ?: now
        while (flagged.size > MAX_SEEN) flagged.remove(flagged.keys.first())
        save(serialize())
    }

    /** Forgets everything (seen messages, texts this hour, recent senders), e.g. after a test run. */
    @Synchronized
    fun clear() {
        seen.clear(); flagged.clear(); sent.clear(); recent.clear()
        save(serialize())
    }

    private fun key(app: String, sender: String, text: String) = "$app|$sender|${text.trim()}".hashCode()

    private fun prune(now: Long) {
        seen.entries.removeAll { now - it.value >= seenWindowMs }
        flagged.entries.removeAll { now - it.value >= seenWindowMs }
    }

    enum class Decision { Send, BelowMinimum, Repeat, RateLimited }

    @Synchronized
    fun decide(priority: Priority, minimum: Priority, sender: String, category: String): Decision {
        if (priority.ordinal > minimum.ordinal) return Decision.BelowMinimum
        val now = clock()
        val key = "$sender|$category"
        recent[key]?.let { if (now - it < repeatWindowMs && priority != Priority.High) return Decision.Repeat }
        while (sent.isNotEmpty() && now - sent.first() > HOUR) sent.removeFirst()
        if (sent.size >= maxPerHour) return Decision.RateLimited
        sent.addLast(now)
        recent[key] = now
        recent.entries.removeAll { now - it.value > HOUR }
        save(serialize())
        return Decision.Send
    }

    /** Plain-text form: "s <hash> <time>" (flagged messages only), "t <time>" and "r <time> <key>" lines. */
    @Synchronized
    fun serialize(): String = buildString {
        flagged.forEach { (k, v) -> append("s ").append(k).append(' ').append(v).append('\n') }
        sent.forEach { append("t ").append(it).append('\n') }
        recent.forEach { (k, v) -> append("r ").append(v).append(' ').append(k.replace('\n', ' ')).append('\n') }
    }

    private fun restore(text: String) {
        for (line in text.lineSequence()) {
            val parts = line.split(' ', limit = 3)
            when (parts.getOrNull(0)) {
                // Older files have no time on "s" lines: treat those as seen now.
                "s" -> parts.getOrNull(1)?.toIntOrNull()?.let { flagged[it] = parts.getOrNull(2)?.toLongOrNull() ?: clock() }
                "t" -> parts.getOrNull(1)?.toLongOrNull()?.let { sent.addLast(it) }
                "r" -> { val t = parts.getOrNull(1)?.toLongOrNull(); val k = parts.getOrNull(2); if (t != null && k != null) recent[k] = t }
            }
        }
    }

    companion object {
        const val HOUR = 3_600_000L
        private const val MAX_SEEN = 2000

        /**
         * The SMS the parent receives: plain ASCII and at most 160 characters, so it goes out as a single
         * standard text. One emoji, curly quote or the narrow space Android puts in "10:24 AM" would
         * otherwise switch the whole message to Unicode (70 characters a part) and split it into several
         * parts, which networks deliver more slowly and sometimes out of order.
         */
        fun smsText(child: String, app: String, sender: String, category: String, priority: Priority,
                    excerpt: String, time: String): String {
            val who = ascii(child).take(20).ifBlank { "your child" }
            val from = ascii(sender).take(20).let { if (it.isBlank()) "" else " from $it" }
            val head = "SafeWatch ${priority.name.uppercase()}: ${ascii(category)} on ${ascii(app)}$from, ${ascii(time)}."
            val tail = " Check on $who. Help 1930/1098"
            val room = SMS_MAX - head.length - tail.length - 3 // space and two quotes
            val words = ascii(excerpt)
            val quote = if (room < 8) "" else if (words.length <= room) words else words.take(room - 3).trimEnd() + "..."
            val text = if (quote.isEmpty()) head + tail else "$head \"$quote\"$tail"
            return text.take(SMS_MAX)
        }

        /** Characters every phone network sends in the standard 7-bit alphabet. */
        private const val SMS_MAX = 160

        /** Folds text to printable ASCII: accents removed, other symbols and emoji dropped, spaces collapsed. */
        fun ascii(s: String): String =
            java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFD)
                .replace(Regex("\\p{Mn}+"), "")
                .replace('\u2018', '\'').replace('\u2019', '\'').replace('\u201C', '"').replace('\u201D', '"')
                .replace(Regex("[^\\x20-\\x7E]"), " ")
                .replace(Regex("[\\[\\]{}~^|\\\\`]"), " ") // GSM "extension" characters count double
                .replace(Regex(" +"), " ").trim()
    }
}
