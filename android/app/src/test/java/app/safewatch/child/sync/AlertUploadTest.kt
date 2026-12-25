package app.safewatch.child.sync

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AlertUploadTest {

    private val alert = AlertUpload(
        excerpt = "you are so \"dumb\"\nnobody likes you",
        category = "harassment", score = 0.93, priority = "High",
        reasons = listOf("dumb", "nobody likes you"), source = "model",
        app = "WhatsApp", sender = "Arun", createdAt = 1_766_620_800_000L, // 2025-12-25T00:00:00Z
    )

    @Test fun buildsReportAlertArguments() {
        assertEquals(
            "{\"p_excerpt\":\"you are so \\\"dumb\\\"\\nnobody likes you\",\"p_category\":\"harassment\"," +
                "\"p_score\":0.93,\"p_priority\":\"High\",\"p_reasons\":[\"dumb\",\"nobody likes you\"]," +
                "\"p_source\":\"model\",\"p_app\":\"WhatsApp\",\"p_sender\":\"Arun\"," +
                "\"p_created_at\":\"2025-12-25T00:00:00Z\"}",
            alert.toArgs(),
        )
    }

    @Test fun limitsSizes() {
        val args = alert.copy(excerpt = "x".repeat(1000), reasons = List(9) { "r$it" }, score = 3.0).toArgs()
        assertTrue(args.contains("\"" + "x".repeat(280) + "\""))
        assertFalse(args.contains("x".repeat(281)))
        assertTrue(args.contains("\"p_reasons\":[\"r0\",\"r1\",\"r2\",\"r3\",\"r4\"]"))
        assertTrue(args.contains("\"p_score\":1.0"))
    }

    @Test fun argumentsAreOneLineForTheQueue() {
        assertFalse(alert.toArgs().contains('\n'))
    }

    @Test fun tokenGoesFirst() {
        assertTrue(Json.withField("p_token", "secret", alert.toArgs()).startsWith("{\"p_token\":\"secret\",\"p_excerpt\":"))
    }
}
