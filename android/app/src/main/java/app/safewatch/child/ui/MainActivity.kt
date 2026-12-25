package app.safewatch.child.ui

import android.Manifest
import android.content.ComponentName
import android.content.DialogInterface
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.InputFilter
import android.text.InputType
import android.text.format.DateUtils
import android.view.LayoutInflater
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.view.isVisible
import app.safewatch.child.R
import app.safewatch.child.SafeWatchApp
import app.safewatch.child.alert.SmsSender
import app.safewatch.child.data.SmsStatus
import app.safewatch.child.data.AlertLog
import app.safewatch.child.data.Prefs
import app.safewatch.child.databinding.ActivityMainBinding
import app.safewatch.child.databinding.ItemAlertBinding
import app.safewatch.child.databinding.ItemStepBinding
import app.safewatch.child.monitor.ActiveNotice
import app.safewatch.child.monitor.MonitorService
import app.safewatch.child.sync.CloudException
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout

class MainActivity : AppCompatActivity() {

    private lateinit var b: ActivityMainBinding
    private lateinit var prefs: Prefs
    private lateinit var log: AlertLog
    private val app get() = application as SafeWatchApp

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        log = AlertLog(this) { prefs.retentionDays }
        b = ActivityMainBinding.inflate(layoutInflater)
        setContentView(b.root)
        b.testSms.setOnClickListener { sendTest() }
        b.settings.setOnClickListener { startActivity(Intent(this, SetupActivity::class.java)) }
        b.cloudLink.setOnClickListener { showLinkDialog() }
        b.cloudUnlink.setOnClickListener { confirmUnlink() }
    }

    override fun onResume() {
        super.onResume()
        if (!prefs.isConfigured) {
            startActivity(Intent(this, SetupActivity::class.java)); finish(); return
        }
        b.root.isVisible = PinGate.isUnlocked()
        PinGate.require(this, prefs) { b.root.isVisible = true; render(); refreshCloud() }
    }

    private fun listenerEnabled() = NotificationManagerCompat.getEnabledListenerPackages(this).contains(packageName)
    private fun granted(p: String) = ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED

    private fun render() {
        val listening = listenerEnabled()
        if (listening) ActiveNotice.show(this)
        val sms = granted(Manifest.permission.SEND_SMS)
        val on = listening && sms
        b.statusTitle.setText(if (on) R.string.status_on else R.string.status_off)
        b.statusTitle.setTextColor(getColor(if (on) R.color.ok else R.color.bad))
        b.statusText.setText(if (on) R.string.status_on_text else R.string.status_off_text)
        b.statusCard.setCardBackgroundColor(getColor(if (on) R.color.ok_soft else R.color.bad_soft))

        b.steps.removeAllViews()
        addStep(R.string.step_notifications, R.string.step_notifications_text, listening) {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
                Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                    .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                        ComponentName(this, MonitorService::class.java).flattenToString())
            else Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
            runCatching { startActivity(intent) }.onFailure { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        }
        addStep(R.string.step_sms, R.string.step_sms_text, sms) {
            requestPermissions(arrayOf(Manifest.permission.SEND_SMS), REQ_SMS)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            addStep(R.string.step_post, R.string.step_post_text, granted(Manifest.permission.POST_NOTIFICATIONS)) {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_POST)
            }
        }

        b.parentText.text = getString(R.string.alerts_to, prefs.parentNumber, prefs.minPriority.name)
        renderCloud()

        b.alerts.removeAllViews()
        val items = log.all().asReversed().take(20)
        if (items.isEmpty()) {
            val empty = layoutInflater.inflate(android.R.layout.simple_list_item_1, b.alerts, false) as android.widget.TextView
            empty.setText(R.string.recent_empty); empty.setTextAppearance(R.style.Text_Body); empty.setPadding(0, 8, 0, 0)
            b.alerts.addView(empty)
        }
        for (a in items) {
            val row = ItemAlertBinding.inflate(LayoutInflater.from(this), b.alerts, false)
            row.priority.text = a.priority
            val (fg, bg) = when (a.priority) { "High" -> R.color.bad to R.color.bad_soft; "Medium" -> R.color.warn to R.color.warn_soft; else -> R.color.ok to R.color.ok_soft }
            row.priority.setTextColor(getColor(fg)); row.priority.background.setTint(getColor(bg))
            val ago = DateUtils.getRelativeTimeSpanString(a.time, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS)
            row.meta.text = listOf(a.app, a.sender.ifBlank { null }, ago, getString(smsLabel(a.sms)))
                .filterNotNull().joinToString(" · ")
            row.category.text = a.category
            row.excerpt.text = a.excerpt
            b.alerts.addView(row.root)
        }
    }

    private fun renderCloud() {
        val enabled = app.sync.isEnabled
        val linked = enabled && prefs.isLinked
        b.cloudText.text = when {
            !enabled -> getString(R.string.cloud_disabled)
            linked -> getString(R.string.cloud_linked, prefs.linkedName.ifBlank { getString(R.string.cloud_default_name_plain) })
            else -> getString(R.string.cloud_not_linked)
        }
        b.cloudButtons.isVisible = enabled
        b.cloudLink.isVisible = !linked
        b.cloudUnlink.isVisible = linked
        b.footer.setText(if (linked) R.string.footer_linked else R.string.footer)
    }

    /** Checks the link is still active (the parent may have removed this phone) and sends queued alerts. */
    private fun refreshCloud() {
        if (!app.sync.isEnabled || !prefs.isLinked) return
        app.syncWorker.execute {
            val stillLinked = app.sync.refresh()
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (!stillLinked) Toast.makeText(this, R.string.cloud_removed, Toast.LENGTH_LONG).show()
                renderCloud()
            }
        }
    }

    private fun defaultDeviceName(): String =
        prefs.childName.ifBlank { null }?.let { getString(R.string.cloud_default_name, it) }
            ?: getString(R.string.cloud_default_name_plain)

    private fun showLinkDialog() {
        val pad = (20 * resources.displayMetrics.density).toInt()
        val code = TextInputEditText(this).apply {
            inputType = InputType.TYPE_CLASS_NUMBER
            filters = arrayOf<InputFilter>(InputFilter.LengthFilter(6))
        }
        val codeBox = TextInputLayout(this).apply { hint = getString(R.string.cloud_code); addView(code) }
        val name = TextInputEditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS
            setText(defaultDeviceName())
        }
        val nameBox = TextInputLayout(this).apply { hint = getString(R.string.cloud_device_name); addView(name) }
        val form = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad / 2, pad, 0)
            addView(codeBox)
            addView(nameBox, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = pad / 2 })
        }
        val dialog = MaterialAlertDialogBuilder(this)
            .setTitle(R.string.cloud_link_title)
            .setMessage(R.string.cloud_link_intro)
            .setView(form)
            .setPositiveButton(R.string.cloud_link_button, null)
            .setNegativeButton(R.string.cancel, null)
            .create()
        dialog.setOnShowListener {
            val linkButton = dialog.getButton(DialogInterface.BUTTON_POSITIVE)
            linkButton.setOnClickListener {
                val c = code.text?.toString()?.trim().orEmpty()
                if (!Regex("""\d{6}""").matches(c)) {
                    codeBox.error = getString(R.string.cloud_err_code_format); return@setOnClickListener
                }
                val n = name.text?.toString()?.trim().orEmpty().ifEmpty { defaultDeviceName() }
                codeBox.error = null
                codeBox.helperText = getString(R.string.cloud_linking)
                linkButton.isEnabled = false
                dialog.setCancelable(false)
                app.syncWorker.execute {
                    val outcome = runCatching { app.sync.link(c, n) }
                    runOnUiThread {
                        if (isFinishing || isDestroyed) return@runOnUiThread
                        outcome.onSuccess { linkedAs ->
                            dialog.dismiss()
                            Toast.makeText(this, getString(R.string.cloud_linked_toast, linkedAs), Toast.LENGTH_LONG).show()
                            renderCloud()
                        }.onFailure { e ->
                            codeBox.helperText = null
                            codeBox.error = getString(when ((e as? CloudException)?.reason) {
                                CloudException.Reason.InvalidCode -> R.string.cloud_err_code
                                CloudException.Reason.TooManyAttempts -> R.string.cloud_err_attempts
                                CloudException.Reason.Offline -> R.string.cloud_err_offline
                                else -> R.string.cloud_err_other
                            })
                            linkButton.isEnabled = true
                            dialog.setCancelable(true)
                        }
                    }
                }
            }
        }
        dialog.show()
    }

    private fun confirmUnlink() {
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.cloud_unlink_title)
            .setMessage(R.string.cloud_unlink_text)
            .setPositiveButton(R.string.cloud_unlink) { _, _ ->
                app.sync.unlink()
                Toast.makeText(this, R.string.cloud_unlinked, Toast.LENGTH_SHORT).show()
                renderCloud()
            }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }

    private fun addStep(title: Int, text: Int, done: Boolean, action: () -> Unit) {
        val s = ItemStepBinding.inflate(layoutInflater, b.steps, false)
        s.stepTitle.setText(title); s.stepText.setText(text)
        s.stepButton.setText(if (done) R.string.done else R.string.allow)
        s.stepButton.isEnabled = !done
        s.stepButton.setOnClickListener { action() }
        b.steps.addView(s.root)
    }

    private fun sendTest() {
        if (!SmsSender.canSend(this)) { requestPermissions(arrayOf(Manifest.permission.SEND_SMS), REQ_SMS); return }
        // The final result (sent or failed) is shown by SmsResultReceiver when the network answers.
        val ok = SmsSender.send(this, prefs.parentNumber, getString(R.string.test_sms_text))
        Toast.makeText(this, if (ok) getString(R.string.test_sending) else getString(R.string.test_failed), Toast.LENGTH_SHORT).show()
    }

    private fun smsLabel(s: SmsStatus) = when (s) {
        SmsStatus.NotSent -> R.string.sms_not_sent
        SmsStatus.Sending -> R.string.sms_sending
        SmsStatus.Sent -> R.string.sms_sent
        SmsStatus.Delivered -> R.string.sms_delivered
        SmsStatus.Failed -> R.string.sms_failed
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_POST && listenerEnabled()) ActiveNotice.show(this)
        render()
    }

    companion object {
        private const val REQ_SMS = 1
        private const val REQ_POST = 2
    }
}
