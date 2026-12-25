package app.safewatch.child.sync

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import java.io.File
import java.nio.file.Files

class PendingQueueTest {
    private val dir: File = Files.createTempDirectory("queue").toFile()
    private val file = File(dir, "pending_alerts.txt")

    @After fun cleanUp() { dir.deleteRecursively() }

    @Test fun keepsOrderAcrossInstances() {
        PendingQueue(file).apply { add("{\"a\":1}"); add("{\"a\":2}") }
        assertEquals(listOf("{\"a\":1}", "{\"a\":2}"), PendingQueue(file).items())
    }

    @Test fun dropsOldestBeyondLimit() {
        val q = PendingQueue(file, max = 3)
        (1..5).forEach { q.add("{\"n\":$it}") }
        assertEquals(listOf("{\"n\":3}", "{\"n\":4}", "{\"n\":5}"), q.items())
    }

    @Test fun defaultLimitIs200() {
        val q = PendingQueue(file)
        repeat(250) { q.add("{\"n\":$it}") }
        assertEquals(200, q.items().size)
        assertEquals("{\"n\":50}", q.items().first())
    }

    @Test fun removesOnlySentItems() {
        val q = PendingQueue(file)
        q.add("a"); q.add("b"); q.add("a")
        q.remove(listOf("a", "b"))
        assertEquals(listOf("a"), q.items())
        q.remove(listOf("a"))
        assertEquals(emptyList<String>(), q.items())
        assertFalse(file.exists())
    }

    @Test fun clearAndMissingFile() {
        val q = PendingQueue(file)
        assertEquals(emptyList<String>(), q.items())
        q.add("x"); q.clear()
        assertEquals(emptyList<String>(), q.items())
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsMultiLineItems() { PendingQueue(file).add("a\nb") }
}
