package app.safewatch.child.sync

/**
 * Minimal JSON writing for the request bodies and the pending queue. Kept free of Android
 * classes (org.json) so it runs in plain JVM unit tests.
 */
internal object Json {

    /** [s] as a JSON string literal. Control characters are escaped, so the result is always one line. */
    fun quote(s: String): String {
        val out = StringBuilder(s.length + 2).append('"')
        for (c in s) {
            when (c) {
                '"' -> out.append("\\\"")
                '\\' -> out.append("\\\\")
                '\n' -> out.append("\\n")
                '\r' -> out.append("\\r")
                '\t' -> out.append("\\t")
                '\u2028', '\u2029' -> out.append(unicodeEscape(c))
                else -> if (c < ' ') out.append(unicodeEscape(c)) else out.append(c)
            }
        }
        return out.append('"').toString()
    }

    private fun unicodeEscape(c: Char) = "\\u" + c.code.toString(16).padStart(4, '0')

    fun array(items: List<String>): String = items.joinToString(",", "[", "]") { quote(it) }

    /** A JSON number; NaN and infinity are not valid JSON, so they become 0. */
    fun number(d: Double): String = if (d.isFinite()) d.toString() else "0"

    /** Builds a JSON object from already-encoded values. */
    fun obj(vararg fields: Pair<String, String>): String =
        fields.joinToString(",", "{", "}") { (k, v) -> "${quote(k)}:$v" }

    /** Adds a string field at the start of an encoded JSON object. */
    fun withField(name: String, value: String, obj: String): String {
        val body = obj.trim()
        require(body.startsWith("{") && body.endsWith("}")) { "not a JSON object" }
        val rest = body.substring(1).trimStart()
        return if (rest == "}") "{${quote(name)}:${quote(value)}}" else "{${quote(name)}:${quote(value)},$rest"
    }

    /**
     * Reads a JSON string literal such as the body PostgREST returns for a function that
     * returns text. Returns null if [body] is not a JSON string.
     */
    fun unquote(body: String): String? {
        val s = body.trim()
        if (s.length < 2 || s[0] != '"' || s[s.length - 1] != '"') return null
        val out = StringBuilder(s.length)
        var i = 1
        while (i < s.length - 1) {
            val c = s[i]
            if (c != '\\') { out.append(c); i++; continue }
            if (i + 1 >= s.length - 1) return null
            when (val e = s[i + 1]) {
                '"', '\\', '/' -> out.append(e)
                'n' -> out.append('\n')
                'r' -> out.append('\r')
                't' -> out.append('\t')
                'b' -> out.append('\b')
                'f' -> out.append('\u000C')
                'u' -> {
                    if (i + 6 > s.length - 1) return null
                    out.append(s.substring(i + 2, i + 6).toIntOrNull(16)?.toChar() ?: return null)
                    i += 4
                }
                else -> return null
            }
            i += 2
        }
        return out.toString()
    }
}
