package app.safewatch.child

import android.app.Application
import android.util.Log
import app.safewatch.child.sync.CloudSync
import app.safewatch.engine.Model
import java.util.concurrent.Executors
import java.util.concurrent.Future

/** Loads the detection model once, off the main thread, and shares it app-wide with the sync client. */
class SafeWatchApp : Application() {

    val worker = Executors.newSingleThreadExecutor()

    /** Network calls to the parent app run here, one at a time, so detection never waits on them. */
    val syncWorker = Executors.newSingleThreadExecutor()
    val sync by lazy { CloudSync(this) }
    private lateinit var modelFuture: Future<Model>

    override fun onCreate() {
        super.onCreate()
        modelFuture = worker.submit<Model> {
            val start = System.currentTimeMillis()
            assets.open("model.bin").use { Model.load(it) }.also {
                Log.i(TAG, "Model loaded in ${System.currentTimeMillis() - start} ms")
            }
        }
    }

    /** Blocks until the model is ready. Call from [worker] only. */
    fun model(): Model = modelFuture.get()

    companion object { const val TAG = "SafeWatch" }
}
