package app.safewatch.child.ui

import android.Manifest
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.format.DateUtils
import android.view.LayoutInflater
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.view.isVisible
import app.safewatch.child.R
import app.safewatch.child.alert.SmsSender
import app.safewatch.child.data.AlertLog
import app.safewatch.child.data.Prefs
import app.safewatch.child.databinding.ActivityMainBinding
import app.safewatch.child.databinding.ItemAlertBinding
import app.safewatch.child.databinding.ItemStepBinding
import app.safewatch.child.monitor.ActiveNotice
import app.safewatch.child.monitor.MonitorService

class MainActivity : AppCompatActivity() {

    private lateinit var b: ActivityMainBinding
    private lateinit var prefs: Prefs
    private lateinit var log: AlertLog

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        log = AlertLog(this) { prefs.retentionDays }
        b = ActivityMainBinding.inflate(layoutInflater)
        setContentView(b.root)
        b.testSms.setOnClickListener { sendTest() }
        b.settings.setOnClickListener { startActivity(Intent(this, SetupActivity::class.java)) }
    }

    override fun onResume() {
        super.onResume()
        if (!prefs.isConfigured) {
            startActivity(Intent(this, SetupActivity::class.java)); finish(); return
        }
        b.root.isVisible = PinGate.isUnlocked()
        PinGate.require(this, prefs) { b.root.isVisible = true; render() }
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
            row.meta.text = listOf(a.app, a.sender.ifBlank { null }, ago, getString(if (a.smsSent) R.string.sms_sent else R.string.sms_not_sent))
                .filterNotNull().joinToString(" · ")
            row.category.text = a.category
            row.excerpt.text = a.excerpt
            b.alerts.addView(row.root)
        }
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
        val ok = SmsSender.send(this, prefs.parentNumber, getString(R.string.test_sms_text))
        Toast.makeText(this, if (ok) getString(R.string.test_sent, prefs.parentNumber) else getString(R.string.test_failed), Toast.LENGTH_LONG).show()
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
