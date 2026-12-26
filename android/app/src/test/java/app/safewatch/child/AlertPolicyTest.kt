package app.safewatch.child

import app.safewatch.child.alert.AlertPolicy
import app.safewatch.child.alert.AlertPolicy.Decision
import app.safewatch.engine.Priority
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AlertPolicyTest {
    private var now = 0L
    private val policy = AlertPolicy(maxPerHour = 3, clock = { now })

    @Test fun respectsMinimumPriority() {
        assertEquals(Decision.BelowMinimum, policy.decide(Priority.Low, Priority.Medium, "a", "harassment"))
        assertEquals(Decision.Send, policy.decide(Priority.Medium, Priority.Medium, "a", "harassment"))
        assertEquals(Decision.Send, policy.decide(Priority.High, Priority.High, "b", "threat"))
    }

    @Test fun groupsRepeatsButNeverHoldsBackHigh() {
        assertEquals(Decision.Send, policy.decide(Priority.Medium, Priority.Low, "a", "harassment"))
        now += 60_000
        assertEquals(Decision.Repeat, policy.decide(Priority.Medium, Priority.Low, "a", "harassment"))
        assertEquals(Decision.Send, policy.decide(Priority.High, Priority.Low, "a", "harassment"))
        now += 11 * 60_000
        assertEquals(Decision.Send, policy.decide(Priority.Medium, Priority.Low, "a", "harassment"))
    }

    @Test fun capsTextsPerHour() {
        repeat(3) { assertEquals(Decision.Send, policy.decide(Priority.High, Priority.Low, "s$it", "threat")) }
        assertEquals(Decision.RateLimited, policy.decide(Priority.High, Priority.Low, "s9", "threat"))
        now += 61 * 60_000
        assertEquals(Decision.Send, policy.decide(Priority.High, Priority.Low, "s9", "threat"))
    }

    @Test fun ignoresRepostedNotifications() {
        assertTrue(policy.isNew("WhatsApp", "Ravi", "hi"))
        assertFalse(policy.isNew("WhatsApp", "Ravi", "hi"))
        assertTrue(policy.isNew("WhatsApp", "Ravi", "hi again"))
    }

    @Test fun sameMessageAlertsAgainNextDay() {
        assertTrue(policy.isNew("WhatsApp", "Ravi", "i will hurt you"))
        now += 23 * AlertPolicy.HOUR
        assertFalse(policy.isNew("WhatsApp", "Ravi", "i will hurt you"))
        now += 2 * AlertPolicy.HOUR
        assertTrue(policy.isNew("WhatsApp", "Ravi", "i will hurt you"))
    }

    @Test fun readsOlderSavedFormat() {
        val p = AlertPolicy(clock = { now }, restored = "s ${"WhatsApp|Ravi|hi".hashCode()}\n")
        assertFalse(p.isNew("WhatsApp", "Ravi", "hi"))
    }

    @Test fun remembersAcrossRestarts() {
        var saved = ""
        val first = AlertPolicy(maxPerHour = 3, clock = { now }, save = { saved = it })
        assertTrue(first.isNew("Messages", "Ravi", "you are a loser"))
        first.remember("Messages", "Ravi", "you are a loser")
        assertEquals(Decision.Send, first.decide(Priority.Medium, Priority.Low, "Ravi", "harassment"))
        // Phone reboots: Messages reposts the same notification to a fresh service.
        val second = AlertPolicy(maxPerHour = 3, clock = { now }, restored = saved, save = { saved = it })
        assertFalse(second.isNew("Messages", "Ravi", "you are a loser"))
        assertEquals(Decision.Repeat, second.decide(Priority.Medium, Priority.Low, "Ravi", "harassment"))
        repeat(2) { second.decide(Priority.High, Priority.Low, "x$it", "threat") }
        assertEquals(Decision.RateLimited, second.decide(Priority.High, Priority.Low, "y", "threat"))
    }

    @Test fun neverSavesSafeMessages() {
        var saved = ""
        val first = AlertPolicy(clock = { now }, save = { saved = it })
        assertTrue(first.isNew("WhatsApp", "Ravi", "see you at 5"))
        assertFalse(first.isNew("WhatsApp", "Ravi", "see you at 5"))
        assertTrue(first.isNew("WhatsApp", "Ravi", "you are a loser"))
        first.remember("WhatsApp", "Ravi", "you are a loser")
        assertFalse(saved.contains("WhatsApp|Ravi|see you at 5".hashCode().toString()))
        assertTrue(saved.contains("WhatsApp|Ravi|you are a loser".hashCode().toString()))
        // After a restart the safe message is unknown (it is checked again, still nothing is stored).
        val second = AlertPolicy(clock = { now }, restored = saved)
        assertTrue(second.isNew("WhatsApp", "Ravi", "see you at 5"))
        assertFalse(second.isNew("WhatsApp", "Ravi", "you are a loser"))
    }

    @Test fun savedFlaggedMessagesExpire() {
        var saved = ""
        val first = AlertPolicy(clock = { now }, save = { saved = it })
        assertTrue(first.isNew("WhatsApp", "Ravi", "i will hurt you"))
        first.remember("WhatsApp", "Ravi", "i will hurt you")
        now += 25 * AlertPolicy.HOUR
        val second = AlertPolicy(clock = { now }, restored = saved)
        assertTrue(second.isNew("WhatsApp", "Ravi", "i will hurt you"))
    }

    @Test fun clearForgetsEverything() {
        var saved = ""
        val p = AlertPolicy(maxPerHour = 1, clock = { now }, save = { saved = it })
        assertTrue(p.isNew("SMS", "Mum", "test"))
        p.remember("SMS", "Mum", "test")
        assertEquals(Decision.Send, p.decide(Priority.Medium, Priority.Low, "Mum", "harassment"))
        assertEquals(Decision.Repeat, p.decide(Priority.Medium, Priority.Low, "Mum", "harassment"))
        p.clear()
        assertEquals("", saved)
        assertTrue(p.isNew("SMS", "Mum", "test"))
        assertEquals(Decision.Send, p.decide(Priority.Medium, Priority.Low, "Mum", "harassment"))
    }

    @Test fun smsIsShortAndClear() {
        val sms = AlertPolicy.smsText("Anu", "WhatsApp", "Ravi", "Threat", Priority.High, "i know where you live ".repeat(10), "5:40 pm")
        assertTrue(sms, sms.startsWith("SafeWatch HIGH: Threat on WhatsApp from Ravi, 5:40 pm."))
        assertTrue(sms.contains("Check on Anu. Help 1930/1098"))
        assertTrue(sms.length <= 160)
    }

    @Test fun smsFitsOneStandardText() {
        // Android writes "10:24\u202FAM"; emoji and curly quotes would force a multi-part Unicode SMS.
        val sms = AlertPolicy.smsText("Ānu", "WhatsApp", "Ravi \uD83D\uDE0E", "Harassment", Priority.Medium,
            "you\u2019re such a loser \uD83D\uDE02\uD83D\uDE02 nobody likes you ".repeat(5), "10:24\u202FAM")
        assertTrue(sms, sms.length <= 160)
        assertTrue(sms, sms.all { it.code in 0x20..0x7E })
        assertTrue(sms, sms.contains("10:24 AM"))
        assertTrue(sms, sms.contains("you're such a loser"))
        assertTrue(sms, sms.endsWith("Check on Anu. Help 1930/1098"))
    }
}
