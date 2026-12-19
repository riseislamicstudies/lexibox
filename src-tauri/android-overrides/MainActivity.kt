package app.lexibox.desktop

import android.content.Intent
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

// Replaces the generated MainActivity (scripts/patch-android.js copies it in).
// Adds "LexiBox" to the text-selection menu of other apps: the selected text is handed to the web app.
class MainActivity : TauriActivity() {
  private var web: WebView? = null
  @Volatile private var pendingText: String? = null

  inner class Bridge {
    // Called by the web app; returns the selected text once, or "".
    @JavascriptInterface
    fun takePending(): String {
      val t = pendingText ?: ""
      pendingText = null
      return t
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    readIntent(intent)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    web = webView
    webView.addJavascriptInterface(Bridge(), "LexiBoxNative")
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    if (readIntent(intent)) {
      web?.post { web?.evaluateJavascript("window.__lexiboxNativeText && window.__lexiboxNativeText()", null) }
    }
  }

  private fun readIntent(intent: Intent?): Boolean {
    if (intent?.action != Intent.ACTION_PROCESS_TEXT) return false
    val t = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()?.trim()
    if (t.isNullOrEmpty()) return false
    pendingText = t
    return true
  }
}
