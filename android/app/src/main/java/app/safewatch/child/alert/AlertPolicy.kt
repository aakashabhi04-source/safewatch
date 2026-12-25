package app.safewatch.child.alert

import app.safewatch.engine.Priority

/**
 * Decides which flagged messages become an SMS to the parent.
 * Pure logic (no Android classes) so it is covered by unit tests.
 */
class AlertPolicy(
    private val maxPerHour: Int = 6,
    private val repeatWindowMs: Long = 10 * 60_000L,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val sent = ArrayDeque<Long>()
    private val recent = LinkedHashMap<String, Long>()
    private val seen = object : LinkedHashMap<Int, Unit>(256, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Int, Unit>?) = size > 300
    }

    /** Chat apps repost the same notification many times; true only the first time. */
    @Synchronized
    fun isNew(app: String, sender: String, text: String): Boolean =
        seen.put("$app|$sender|$text".hashCode(), Unit) == null

    enum class Decision { Send, BelowMinimum, Repeat, RateLimited }

    @Synchronized
    fun decide(priority: Priority, minimum: Priority, sender: String, category: String): Decision {
        if (priority.ordinal > minimum.ordinal) return Decision.BelowMinimum
        val now = clock()
        val key = "$sender|$category"
        recent[key]?.let { if (now - it < repeatWindowMs && priority != Priority.High) return Decision.Repeat }
        while (sent.isNotEmpty() && now - sent.first() > 3_600_000L) sent.removeFirst()
        if (sent.size >= maxPerHour) return Decision.RateLimited
        sent.addLast(now)
        recent[key] = now
        return Decision.Send
    }

    companion object {
        /** The SMS the parent receives. Kept short so it fits in one or two text messages. */
        fun smsText(child: String, app: String, sender: String, category: String, priority: Priority,
                    excerpt: String, time: String): String {
            val who = if (child.isBlank()) "your child's phone" else child
            val from = if (sender.isBlank()) "" else " from $sender"
            val quote = excerpt.replace(Regex("""\s+"""), " ").let { if (it.length > 90) it.take(89) + "…" else it }
            return "SafeWatch alert ($priority): $category on $who.\n$app$from, $time.\n\"$quote\"\n" +
                "Please check in with them. Help: Cyber Crime 1930, Childline 1098."
        }
    }
}
