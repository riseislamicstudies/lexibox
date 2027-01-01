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
// Text selected in other apps arrives through ProcessTextActivity and is handed to the web app.
class MainActivity : TauriActivity() {
  private var web: WebView? = null
  @Volatile private var pendingText: String? = null

  private val bazaar by lazy {
    BazaarBilling(this) { json ->
      web?.post { web?.evaluateJavascript("window.__lexiboxBazaar && window.__lexiboxBazaar(" + JSONObject.quote(json) + ")", null) }
    }
  }
  private var bazaarUsed = false

  inner class Bridge {
    // Cafe Bazaar purchases; the answer comes later through window.__lexiboxBazaar(json).
    @JavascriptInterface
    fun bazaarBuy(id: String, sku: String) { bazaarUsed = true; bazaar.buy(id, sku) }

    @JavascriptInterface
    fun bazaarPurchases(id: String) { bazaarUsed = true; bazaar.purchases(id) }

    @JavascriptInterface
    fun bazaarConsume(id: String, token: String) { bazaarUsed = true; bazaar.consume(id, token) }

    @JavascriptInterface
    fun bazaarPrices(id: String, skus: String) {
      bazaarUsed = true
      bazaar.prices(id, skus.split(",").filter { it.isNotEmpty() })
    }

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
      if (android.os.Build.VERSION.SDK_INT >= 29) {
        // Straight into the Downloads folder, the way browsers do it. (The "Save as" screen of some phones
        // creates an empty file when Downloads is chosen.)
        Thread {
          try {
            val type = if (mime.isEmpty()) "application/octet-stream" else mime
            val values = android.content.ContentValues().apply {
              put(android.provider.MediaStore.Downloads.DISPLAY_NAME, name)
              put(android.provider.MediaStore.Downloads.MIME_TYPE, type)
              put(android.provider.MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS)
              put(android.provider.MediaStore.Downloads.IS_PENDING, 1)
            }
            val uri = contentResolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
              ?: throw java.io.IOException("cannot create the file")
            try {
              val out = contentResolver.openOutputStream(uri) ?: throw java.io.IOException("cannot open the file")
              out.use { it.write(bytes); it.flush() }
              val done = android.content.ContentValues().apply { put(android.provider.MediaStore.Downloads.IS_PENDING, 0) }
              contentResolver.update(uri, done, null, null)
              var size = -1L
              contentResolver.query(uri, arrayOf(android.provider.MediaStore.Downloads.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) size = c.getLong(0)
              }
              if (size >= 0 && size != bytes.size.toLong()) {
                throw java.io.IOException("the file has " + size + " of " + bytes.size + " bytes")
              }
              reportSaved("ok")
            } catch (e: Exception) {
              try { contentResolver.delete(uri, null, null) } catch (x: Exception) { /* ignore */ }
              throw e
            }
          } catch (e: Exception) {
            reportSaved("error: " + (e.message ?: e.javaClass.simpleName))
          }
        }.start()
        return
      }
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

    // Opens a web page (the payment page) in the phone's browser. Only https addresses are allowed.
    @JavascriptInterface
    fun openUrl(url: String): Boolean {
      if (!url.startsWith("https://")) return false
      return try {
        val i = Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url))
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        startActivity(i)
        true
      } catch (e: Exception) {
        false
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

  override fun onDestroy() {
    if (bazaarUsed) bazaar.close()
    super.onDestroy()
  }

  private fun reportSaved(status: String) {
    web?.post { web?.evaluateJavascript("window.__lexiboxSaved && window.__lexiboxSaved(" + JSONObject.quote(status) + ")", null) }
  }

  private fun readIntent(intent: Intent?): Boolean {
    val t = intent?.getStringExtra(ProcessTextActivity.EXTRA_LOOKUP)?.trim()
    if (t.isNullOrEmpty()) return false
    intent.removeExtra(ProcessTextActivity.EXTRA_LOOKUP)    // look it up once only
    pendingText = t
    return true
  }
}
