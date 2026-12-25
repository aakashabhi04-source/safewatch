package app.safewatch.child.sync

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PairingCodeTest {
    @Test fun acceptsDashSpacesAndAnyCase() {
        assertEquals("ABCD2345", PairingCode.normalize("abcd-2345"))
        assertEquals("ABCD2345", PairingCode.normalize(" ABCD 2345 "))
        assertTrue(PairingCode.isValid(PairingCode.normalize("AbCd-2345")))
    }

    @Test fun rejectsWrongLengthOrSymbols() {
        assertTrue(PairingCode.isValid(PairingCode.normalize("123456"))) // older 6-digit codes
        assertFalse(PairingCode.isValid(PairingCode.normalize("12345")))
        assertFalse(PairingCode.isValid(PairingCode.normalize("ABCD-2O45"))) // letter O is never issued
        assertFalse(PairingCode.isValid(PairingCode.normalize("ABCD-23456")))
        assertFalse(PairingCode.isValid(PairingCode.normalize("ABCD_234")))
        assertEquals("ABCD2345", PairingCode.normalize("abcd.2345"))
    }

    @Test fun codeFieldFitsADash() {
        assertEquals(PairingCode.LENGTH + 1, PairingCode.INPUT_MAX)
    }
}
