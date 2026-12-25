package app.safewatch.child.ui

import android.app.Activity
import android.text.InputType
import android.widget.FrameLayout
import app.safewatch.child.R
import app.safewatch.child.data.Prefs
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout

/** Keeps the app's screens behind the parent PIN. Unlocks for five minutes at a time. */
object PinGate {
    private var unlockedUntil = 0L

    fun isUnlocked() = System.currentTimeMillis() < unlockedUntil

    fun unlock() { unlockedUntil = System.currentTimeMillis() + 5 * 60_000L }

    fun require(activity: Activity, prefs: Prefs, onUnlocked: () -> Unit) {
        if (!prefs.isConfigured || isUnlocked()) { onUnlocked(); return }
        val input = TextInputEditText(activity).apply {
            inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
        }
        val box = TextInputLayout(activity).apply { hint = activity.getString(R.string.pin_hint); addView(input) }
        val pad = (20 * activity.resources.displayMetrics.density).toInt()
        val frame = FrameLayout(activity).apply { setPadding(pad, pad / 2, pad, 0); addView(box) }
        val dialog = MaterialAlertDialogBuilder(activity)
            .setTitle(R.string.pin_title)
            .setView(frame)
            .setCancelable(false)
            .setPositiveButton(R.string.unlock, null)
            .setNegativeButton(R.string.cancel) { _, _ -> activity.finish() }
            .create()
        dialog.setOnShowListener {
            dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                if (prefs.checkPin(input.text?.toString().orEmpty())) {
                    unlock()
                    dialog.dismiss(); onUnlocked()
                } else {
                    box.error = activity.getString(R.string.pin_wrong); input.text = null
                }
            }
        }
        dialog.show()
    }
}
