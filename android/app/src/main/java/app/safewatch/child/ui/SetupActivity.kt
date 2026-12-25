package app.safewatch.child.ui

import android.content.Intent
import android.os.Bundle
import android.telephony.PhoneNumberUtils
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.isVisible
import app.safewatch.child.R
import app.safewatch.child.data.Prefs
import app.safewatch.child.databinding.ActivitySetupBinding
import app.safewatch.engine.Priority

/** First-run setup, and later the PIN-protected settings screen. */
class SetupActivity : AppCompatActivity() {

    private lateinit var b: ActivitySetupBinding
    private lateinit var prefs: Prefs
    private val editing get() = prefs.isConfigured

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        b = ActivitySetupBinding.inflate(layoutInflater)
        setContentView(b.root)

        if (editing) {
            b.childName.setText(prefs.childName)
            b.parentNumber.setText(prefs.parentNumber)
            b.pinLayout.helperText = getString(R.string.pin_keep)
            b.consent.isChecked = true
            b.consent.isVisible = false
        }
        b.level.check(when (prefs.minPriority) {
            Priority.High -> R.id.levelHigh; Priority.Medium -> R.id.levelMedium; Priority.Low -> R.id.levelLow
        })
        b.save.setOnClickListener { save() }
    }

    override fun onResume() {
        super.onResume()
        if (editing) {
            b.root.isVisible = PinGate.isUnlocked()
            PinGate.require(this, prefs) { b.root.isVisible = true }
        }
    }

    private fun save() {
        val number = b.parentNumber.text?.toString()?.trim().orEmpty()
        val pin = b.pin.text?.toString().orEmpty()
        val pin2 = b.pin2.text?.toString().orEmpty()
        val digits = number.count { it.isDigit() }
        var ok = true

        b.numberLayout.error = null; b.pinLayout.error = null; b.pin2Layout.error = null; b.consent.error = null
        if (digits < 8 || !PhoneNumberUtils.isGlobalPhoneNumber(number.replace(" ", ""))) {
            b.numberLayout.error = getString(R.string.err_number); ok = false
        }
        val changingPin = !editing || pin.isNotEmpty()
        if (changingPin && !Regex("""\d{4,8}""").matches(pin)) { b.pinLayout.error = getString(R.string.err_pin); ok = false }
        else if (changingPin && pin != pin2) { b.pin2Layout.error = getString(R.string.err_pin_match); ok = false }
        if (!b.consent.isChecked) { b.consent.error = getString(R.string.err_consent); ok = false }
        if (!ok) return

        prefs.childName = b.childName.text?.toString().orEmpty()
        prefs.parentNumber = number.replace(" ", "")
        prefs.minPriority = when (b.level.checkedRadioButtonId) {
            R.id.levelHigh -> Priority.High; R.id.levelLow -> Priority.Low; else -> Priority.Medium
        }
        if (changingPin) prefs.setPin(pin)
        PinGate.unlock()
        startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP))
        finish()
    }
}
