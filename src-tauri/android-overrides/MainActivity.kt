package app.lexibox.desktop

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.app.Activity
import org.json.JSONObject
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

    // "Save as": opens the system file screen, writes the text with Android's own API and checks the size.
    // The result goes back to the page as window.__lexiboxSaved("ok" | "cancel" | "error: ...").
    @JavascriptInterface
    fun saveText(name: String, mime: String, text: String) {
      val bytes = text.toByteArray(Charsets.UTF_8)
      runOnUiThread {
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
          addCategory(Intent.CATEGORY_OPENABLE)
          type = if (mime.isEmpty()) "application/octet-stream" else mime
          putExtra(Intent.EXTRA_TITLE, name)
        }
        try {
          launchActivityForResult(intent) { result ->
            val uri = result?.data?.data
            if (result == null || result.resultCode != Activity.RESULT_OK || uri == null) {
              reportSaved("cancel")
            } else {
              Thread {
                try {
                  val out = contentResolver.openOutputStream(uri, "wt") ?: throw java.io.IOException("cannot open the file")
                  out.use { it.write(bytes); it.flush() }
                  val size = contentResolver.openFileDescriptor(uri, "r")?.use { it.statSize } ?: -1L
                  if (size >= 0 && size != bytes.size.toLong()) {
                    throw java.io.IOException("the file has " + size + " of " + bytes.size + " bytes")
                  }
                  reportSaved("ok")
                } catch (e: Exception) {
                  reportSaved("error: " + (e.message ?: e.javaClass.simpleName))
                }
              }.start()
            }
          }
        } catch (e: Exception) {
          reportSaved("error: " + (e.message ?: e.javaClass.simpleName))
        }
      }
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

  private fun reportSaved(status: String) {
    web?.post { web?.evaluateJavascript("window.__lexiboxSaved && window.__lexiboxSaved(" + JSONObject.quote(status) + ")", null) }
  }

  private fun readIntent(intent: Intent?): Boolean {
    if (intent?.action != Intent.ACTION_PROCESS_TEXT) return false
    val t = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()?.trim()
    if (t.isNullOrEmpty()) return false
    pendingText = t
    return true
  }
}
