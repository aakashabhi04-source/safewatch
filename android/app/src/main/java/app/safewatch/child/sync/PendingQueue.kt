package app.safewatch.child.sync

import java.io.File

/**
 * Alerts that could not be uploaded yet (for example while the phone was offline), one
 * encoded report_alert argument object per line. Holds at most [max] items; the oldest
 * are dropped first. Only flagged messages are ever added.
 */
class PendingQueue(private val file: File, private val max: Int = MAX_ITEMS) {

    @Synchronized
    fun add(item: String) {
        require('\n' !in item && '\r' !in item) { "queue items must be one line" }
        write((read() + item).takeLast(max))
    }

    @Synchronized
    fun items(): List<String> = read()

    /** Removes one stored copy of each of [done], keeping anything added meanwhile. */
    @Synchronized
    fun remove(done: Collection<String>) {
        if (done.isEmpty()) return
        val left = read().toMutableList()
        done.forEach { left.remove(it) }
        write(left)
    }

    @Synchronized
    fun clear() { file.delete() }

    private fun read(): List<String> =
        if (file.exists()) runCatching { file.readLines().filter { it.isNotBlank() } }.getOrDefault(emptyList())
        else emptyList()

    private fun write(items: List<String>) {
        if (items.isEmpty()) { file.delete(); return }
        val tmp = File(file.parentFile, file.name + ".tmp")
        tmp.writeText(items.joinToString("\n", postfix = "\n"))
        if (!tmp.renameTo(file)) { file.delete(); tmp.renameTo(file) }
    }

    companion object { const val MAX_ITEMS = 200 }
}
