package app.safewatch.child.monitor

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import app.safewatch.child.R
import app.safewatch.child.ui.MainActivity

/** The visible "SafeWatch is active" notice, so the phone's user always knows it is on. */
object ActiveNotice {
    private const val CHANNEL = "status"
    private const val ID = 1

    fun show(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, context.getString(R.string.channel_status),
            NotificationManager.IMPORTANCE_LOW))
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return
        val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_shield)
            .setContentTitle(context.getString(R.string.active_title))
            .setContentText(context.getString(R.string.active_text))
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(open)
            .build()
        runCatching { nm.notify(ID, n) }
    }
}
