package foundation.updates

import android.app.DownloadManager
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.*
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.*
import android.provider.Settings
import android.view.*
import android.widget.*
import androidx.activity.ComponentActivity
import androidx.core.graphics.PathParser
import androidx.lifecycle.*
import java.util.concurrent.Executors

/** The Activity owns the authenticated request. This card follows only its saved APK id. */
class UpdateCard(
    private val host: ComponentActivity,
    private val root: FrameLayout,
    prefsName: String,
    private val accent: Int,
    private val retry: (String) -> Unit
) : DefaultLifecycleObserver {
    private val prefs = host.getSharedPreferences(prefsName, 0)
    private val manager = host.getSystemService(DownloadManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private val version = host.packageManager.getPackageInfo(host.packageName, 0)
    private val id get() = prefs.getLong("download_id", -1L)
    private var foreground = false
    private var checking = false
    private var url: String? = null
    private var hidden = false
    private var finished = false
    private val poll = Runnable { refresh(id) }
    private val green = Color.parseColor("#86dfb1")
    private val amber = Color.parseColor("#f7d372")
    private val red = Color.parseColor("#ffa399")
    private fun dp(n: Int) = (n * root.resources.displayMetrics.density + .5f).toInt()
    private fun shape(color: Int, radius: Int) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = dp(radius).toFloat()
    }
    private fun label(size: Int, bold: Boolean = false) = TextView(host).apply {
        textSize = size.toFloat()
        includeFontPadding = false
        if (bold) typeface = Typeface.DEFAULT_BOLD
        setTextColor(if (bold) Color.WHITE else Color.parseColor("#c5c5cc"))
    }
    private val title = label(15, true)
    private val detail = label(13)
    private val action = label(13, true)
    private val percent = label(15, true)
    private val bar = ProgressBar(host, null, android.R.attr.progressBarStyleHorizontal).apply {
        max = 100
        progressBackgroundTintList = ColorStateList.valueOf(0x30ffffff)
    }
    private val icon = object : View(host) {
        private val pen = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 2f
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        private var path = Path()
        fun drawSymbol(symbol: String, tint: Int) {
            path = PathParser.createPathFromPathData(symbol) ?: Path()
            pen.color = tint
            background = shape((tint and 0xffffff) or 0x22000000, 20)
            invalidate()
        }
        override fun onDraw(canvas: Canvas) {
            canvas.save()
            canvas.translate(width * .2f, height * .2f)
            canvas.scale(width / 40f, height / 40f)
            canvas.drawPath(path, pen)
            canvas.restore()
        }
    }
    private val card = LinearLayout(host).apply {
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(70)
        setPadding(dp(12), dp(8), dp(12), dp(8))
        background = shape(Color.parseColor("#29292f"), 16).apply { setStroke(dp(1), 0x18ffffff) }
        elevation = dp(8).toFloat()
        addView(icon, dp(35), dp(35))
        val copy = LinearLayout(host).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), 0, dp(8), 0)
            addView(LinearLayout(host).apply {
                gravity = Gravity.CENTER_VERTICAL
                addView(title, LinearLayout.LayoutParams(0, -2, 1f))
                addView(percent)
            }, -1, -2)
            detail.setPadding(0, dp(2), 0, 0)
            addView(detail)
            addView(bar, -1, dp(10))
        }
        addView(copy, LinearLayout.LayoutParams(0, -2, 1f))
        action.gravity = Gravity.CENTER
        action.minimumHeight = dp(44)
        action.setPadding(dp(13), 0, dp(13), 0)
        action.setTextColor(Color.parseColor("#18151d"))
        addView(action, -2, -2)
        title.accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        contentDescription = "Hide update status"
        setOnClickListener { hidden = true; visibility = View.GONE }
        visibility = View.GONE
    }
    init {
        root.addView(card, FrameLayout.LayoutParams(-1, -2, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply {
            setMargins(dp(12), dp(8), dp(12), 0)
        })
        root.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            val width = minOf(dp(430), root.width - root.paddingLeft - root.paddingRight - dp(24))
            if (width > 0 && card.layoutParams.width != width) card.layoutParams = card.layoutParams.apply { this.width = width }
        }
        host.lifecycle.addObserver(this)
    }

    private val arrow = "M12 3V16M7 11L12 16L17 11M4 16V21H20V16"
    private val shield = "M12 2L20 5V11Q20 18 12 22Q4 18 4 11V5ZM9 11L11 13L15 9"
    private val alert = "M12 8V12M12 16V16.1M12 3A9 9 0 1 1 11.99 3Z"
    private fun show(name: String, message: String, tint: Int = accent, symbol: String = arrow,
                     progress: Int? = null, button: String? = null, click: () -> Unit = {}) {
        if (hidden && button == null) return
        if (title.text != name) title.text = name
        detail.text = message
        icon.drawSymbol(symbol, tint)
        percent.visibility = if (progress != null && progress >= 0) View.VISIBLE else View.GONE
        percent.setTextColor(tint)
        percent.text = progress.toString() + "%"
        bar.visibility = if (progress == null) View.GONE else View.VISIBLE
        bar.isIndeterminate = progress == -1
        bar.progressTintList = ColorStateList.valueOf(tint)
        bar.indeterminateTintList = bar.progressTintList
        if (progress != null && progress >= 0) bar.progress = progress
        action.visibility = if (button == null) View.GONE else View.VISIBLE
        action.text = button
        action.background = shape(accent, 24)
        action.setOnClickListener { click() }
        card.visibility = View.VISIBLE
    }

    override fun onResume(owner: LifecycleOwner) {
        foreground = true
        val source = prefs.getLong("apk_source", 0)
        if (id >= 0 && (source == 0L || version.lastUpdateTime > source)) {
            val installed = prefs.getBoolean("installer_opened", false)
            clear()
            if (installed) {
                show("Update complete", "Version " + version.versionName, green, "M4 12L9 17L20 6", button = "Done") { card.visibility = View.GONE }
                main.postDelayed({ if (id < 0) card.visibility = View.GONE }, 4500)
            }
        } else if (id >= 0) {
            finished = false
            refresh(id)
        }
    }

    override fun onPause(owner: LifecycleOwner) {
        foreground = false
        main.removeCallbacks(poll)
    }

    override fun onDestroy(owner: LifecycleOwner) {
        main.removeCallbacksAndMessages(null)
        worker.shutdownNow()
    }

    private fun clear() {
        prefs.edit().remove("download_id").remove("apk_source").remove("installer_opened").apply()
        finished = false
        main.removeCallbacks(poll)
    }

    fun begin(link: String): Boolean {
        hidden = false
        url = link
        if (prefs.getBoolean("installer_opened", false)) {
            runCatching { manager.remove(id) }
            clear()
        }
        if (id >= 0) {
            if (finished) {
                install(id)
                return false
            }
            finished = false
            if (title.text.isNotEmpty()) card.visibility = View.VISIBLE
            refresh(id)
            return false
        }
        show("Starting download", "Connecting to the server…", progress = -1)
        return true
    }

    fun track(download: Long) {
        prefs.edit().putLong("download_id", download).putLong("apk_source", version.lastUpdateTime)
            .remove("installer_opened").apply()
        refresh(download)
    }

    fun failed(reason: String) {
        clear()
        val link = url
        show("Download failed", reason, red, alert, button = if (link == null) "Close" else "Retry") {
            card.visibility = View.GONE
            if (link != null) retry(link)
        }
    }

    private data class Snapshot(val status: Int, val bytes: Long, val total: Long, val reason: Int, val link: String?)
    private fun read(download: Long): Snapshot? =
        manager.query(DownloadManager.Query().setFilterById(download))?.use { c ->
            if (!c.moveToFirst()) return null
            fun number(key: String) = c.getLong(c.getColumnIndexOrThrow(key))
            Snapshot(number(DownloadManager.COLUMN_STATUS).toInt(), number(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR),
                number(DownloadManager.COLUMN_TOTAL_SIZE_BYTES), number(DownloadManager.COLUMN_REASON).toInt(),
                c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_URI)))
        }

    fun refresh(download: Long) {
        if (!foreground || checking || finished || download < 0 || download != id) return
        checking = true
        main.removeCallbacks(poll)
        worker.execute {
            val result = runCatching { read(download) }
            main.post {
                checking = false
                if (!foreground || host.isDestroyed || download != id) return@post
                if (result.isFailure) {
                    show("Checking download", "Waiting for Android…", amber, alert, button = "Retry") { refresh(download) }
                    return@post
                }
                val state = result.getOrNull() ?: return@post failed("Download no longer available")
                if (url == null) url = state.link
                val p = if (state.total > 0) (100.0 * state.bytes / state.total).toInt().coerceIn(0, 100) else -1
                when (state.status) {
                    DownloadManager.STATUS_FAILED -> failed(when (state.reason) {
                        DownloadManager.ERROR_INSUFFICIENT_SPACE -> "Free up some storage and retry"
                        DownloadManager.ERROR_TOO_MANY_REDIRECTS -> "Too many server redirects"
                        DownloadManager.ERROR_UNHANDLED_HTTP_CODE, DownloadManager.ERROR_HTTP_DATA_ERROR -> "Server couldn’t deliver the update"
                        DownloadManager.ERROR_CANNOT_RESUME -> "Download couldn’t resume"
                        DownloadManager.ERROR_FILE_ERROR -> "Android couldn’t save the file"
                        else -> "Check your connection and retry"
                    })
                    DownloadManager.STATUS_SUCCESSFUL -> {
                        finished = true
                        val opened = prefs.getBoolean("installer_opened", false)
                        if (opened) ready(download, "Installation paused")
                        else {
                            show("Preparing update", "Download complete", accent, shield)
                            main.postDelayed({ if (foreground && finished && download == id) install(download) }, 400)
                        }
                    }
                    else -> {
                        val paused = state.status == DownloadManager.STATUS_PAUSED
                        val pending = state.status == DownloadManager.STATUS_PENDING
                        val amount = String.format("%.1f", state.bytes.coerceAtLeast(0) / 1000000.0)
                        val size = if (p < 0) amount + " MB downloaded" else amount + String.format(" of %.1f MB", state.total / 1000000.0)
                        if (paused) show("Download paused", "Android will retry automatically", amber, alert, if (p < 0) null else p)
                        else if (pending) show("Starting download", "Waiting for Android…", progress = -1)
                        else show("Downloading update", size, progress = p)
                        main.postDelayed(poll, 700)
                    }
                }
            }
        }
    }

    private fun ready(download: Long, name: String) {
        show(name, "Update saved on this device", if (name == "Ready to install") green else amber, shield, button = "Install") {
            install(download)
        }
    }

    private fun install(download: Long) {
        if (!foreground || download != id) return
        if (Build.VERSION.SDK_INT >= 26 && !host.packageManager.canRequestPackageInstalls()) {
            show("Allow installs", "Enable “Allow from this source”", amber, shield, button = "Settings") {
                runCatching { host.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + host.packageName))) }
                    .onFailure { ready(download, "Check install settings") }
            }
            return
        }
        runCatching {
            val uri = manager.getUriForDownloadedFile(download) ?: return failed("Update file unavailable")
            show("Opening installer", "Confirm the update in Android", accent, shield)
            host.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            prefs.edit().putBoolean("installer_opened", true).apply()
        }.onFailure { ready(download, "Ready to install") }
    }
}
