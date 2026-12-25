package app.safewatch.child.sync

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class JsonTest {

    @Test fun quotesAndEscapes() {
        assertEquals("\"a\\\"b\\\\c\"", Json.quote("a\"b\\c"))
        assertEquals("\"line1\\nline2\\r\\t\"", Json.quote("line1\nline2\r\t"))
        assertEquals("\"\\u0001\\u2028\"", Json.quote("\u0001\u2028"))
        assertEquals("\"தமிழ் 😀\"", Json.quote("தமிழ் 😀"))
    }

    @Test fun quotedTextIsAlwaysOneLine() {
        assertFalse(Json.quote("a\nb\rc\u000bd").contains('\n'))
        assertFalse(Json.quote("a\nb\rc").contains('\r'))
    }

    @Test fun numbersAndArrays() {
        assertEquals("0.92", Json.number(0.92))
        assertEquals("0", Json.number(Double.NaN))
        assertEquals("[\"a\",\"b \\\"c\\\"\"]", Json.array(listOf("a", "b \"c\"")))
        assertEquals("[]", Json.array(emptyList()))
    }

    @Test fun addsFieldToObject() {
        assertEquals("{\"p_token\":\"t\",\"a\":1}", Json.withField("p_token", "t", "{\"a\":1}"))
        assertEquals("{\"p_token\":\"t\"}", Json.withField("p_token", "t", "{}"))
    }

    @Test fun unquotesServerStrings() {
        assertEquals("abc123", Json.unquote("\"abc123\""))
        assertEquals("Riya's phone", Json.unquote(" \"Riya's phone\"\n"))
        assertEquals("", Json.unquote("\"\""))
        assertEquals("a\"b\\c\nd/é", Json.unquote("\"a\\\"b\\\\c\\nd\\/\\u00e9\""))
        assertNull(Json.unquote("abc"))
        assertNull(Json.unquote("\"bad\\\""))
    }

    @Test fun roundTrip() {
        val s = "Hi \"you\"\n\\ \u0007 தமிழ்"
        assertEquals(s, Json.unquote(Json.quote(s)))
    }
}
