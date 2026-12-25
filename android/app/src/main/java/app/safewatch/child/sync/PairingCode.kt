package app.safewatch.child.sync

/**
 * Codes the parent app shows for linking a phone: 8 letters and digits, displayed as ABCD-2345.
 * The server accepts them in any case, with or without the dash; they are sent upper case without it.
 */
object PairingCode {
    /** Longest input accepted in the code field: 8 characters and a dash. */
    const val INPUT_MAX = 9
    const val LENGTH = 8

    /** The server's alphabet: no I, O, 0 or 1, so codes can't be misread. */
    private val FORMAT = Regex("[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{$LENGTH}")
    /** 6-digit codes from parent apps set up before the 8-character codes; still accepted by the server until it is updated. */
    private val LEGACY = Regex("[0-9]{6}")

    /** Keeps only letters and digits, capitalised (as the server does), e.g. "abcd-2345" becomes "ABCD2345". */
    fun normalize(input: String): String = input.uppercase().filter { it in 'A'..'Z' || it in '0'..'9' }

    /** True for a [normalize]d code of the right shape. The server decides whether it is valid. */
    fun isValid(code: String): Boolean = FORMAT.matches(code) || LEGACY.matches(code)
}
