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
        assertEquals(Decision.Send, first.decide(Priority.Medium, Priority.Low, "Ravi", "harassment"))
        // Phone reboots: Messages reposts the same notification to a fresh service.
        val second = AlertPolicy(maxPerHour = 3, clock = { now }, restored = saved, save = { saved = it })
        assertFalse(second.isNew("Messages", "Ravi", "you are a loser"))
        assertEquals(Decision.Repeat, second.decide(Priority.Medium, Priority.Low, "Ravi", "harassment"))
        repeat(2) { second.decide(Priority.High, Priority.Low, "x$it", "threat") }
        assertEquals(Decision.RateLimited, second.decide(Priority.High, Priority.Low, "y", "threat"))
    }

    @Test fun smsIsShortAndClear() {
        val sms = AlertPolicy.smsText("Anu", "WhatsApp", "Ravi", "Threat", Priority.High, "i know where you live ".repeat(10), "5:40 pm")
        assertTrue(sms.startsWith("SafeWatch alert (High): Threat on Anu."))
        assertTrue(sms.contains("1930"))
        assertTrue(sms.length < 320)
    }
}
