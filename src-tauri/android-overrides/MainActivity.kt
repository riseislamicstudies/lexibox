package app.lexibox.desktop

import android.content.ClipboardManager
import android.content.Context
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

    // Text on the clipboard, or "". Android does not tell us the sentence around a selected word, so the app
    // uses a copied sentence as context when it contains the selected word. Only read right after a lookup.
    @JavascriptInterface
    fun clipboardText(): String {
      return try {
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this@MainActivity)?.toString() ?: ""
      } catch (e: Exception) {
        ""
      }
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
