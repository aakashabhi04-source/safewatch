package app.safewatch.child.sync

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import app.safewatch.child.SafeWatchApp
import java.util.concurrent.TimeUnit

/**
 * Background sync with the parent app, run by WorkManager when the phone is online:
 * sends alerts queued while offline (retrying with backoff) and, every few hours,
 * checks the link and picks up the parent's settings.
 */
class SyncWorker(context: Context, params: WorkerParameters) : Worker(context, params) {

    override fun doWork(): Result {
        val app = applicationContext as SafeWatchApp
        if (!app.sync.isEnabled) return Result.success()
        // Run on the sync thread so queue access stays in order with live uploads.
        val pending = app.syncWorker.submit<Boolean> {
            app.sync.refresh(fromWorker = true)
            app.sync.hasPending
        }.get()
        return if (pending && runAttemptCount < MAX_ATTEMPTS) Result.retry() else Result.success()
    }

    companion object {
        private const val RETRY = "safewatch-upload-retry"
        private const val PERIODIC = "safewatch-sync"
        private const val MAX_ATTEMPTS = 20

        private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        /**
         * Sends queued alerts as soon as the phone is online, retrying with exponential backoff.
         * Appends to a run in progress, so an alert queued while it finishes still gets a run.
         */
        fun scheduleRetry(context: Context) {
            val request = OneTimeWorkRequestBuilder<SyncWorker>()
                .setConstraints(online)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(RETRY, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
        }

        /** Checks the link and settings every 6 hours while the phone is linked. */
        fun schedulePeriodic(context: Context) {
            val request = PeriodicWorkRequestBuilder<SyncWorker>(6, TimeUnit.HOURS).setConstraints(online).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, request)
        }

        fun cancelAll(context: Context) {
            WorkManager.getInstance(context).apply { cancelUniqueWork(RETRY); cancelUniqueWork(PERIODIC) }
        }
    }
}
