package app.safewatch.child.sync

/**
 * Codes the parent app shows for linking a phone: 8 letters and digits, displayed as ABCD-2345.
 * The server accepts them in any case, with or without the dash; they are sent upper case without it.
 */
object PairingCode {
    /** Longest input accepted in the code field: 8 characters and a dash. */
    const val INPUT_MAX = 9
    const val LENGTH = 8

    private val FORMAT = Regex("[A-Z0-9]{$LENGTH}")

    /** Removes dashes and spaces and capitalises, e.g. "abcd-2345" becomes "ABCD2345". */
    fun normalize(input: String): String = input.filterNot { it == '-' || it.isWhitespace() }.uppercase()

    /** True for a [normalize]d code of the right shape. The server decides whether it is valid. */
    fun isValid(code: String): Boolean = FORMAT.matches(code)
}
