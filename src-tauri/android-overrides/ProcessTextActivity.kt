package app.lexibox.desktop

import android.app.Activity
import android.content.Intent
import android.os.Bundle

// The "LexiBox" entry of the text-selection menu in other apps. It shows nothing: it passes the selected text
// to the one real app window and closes. (Opening MainActivity directly would create a second copy of the app
// inside the other program's task, which only shows a black screen.)
class ProcessTextActivity : Activity() {
  companion object { const val EXTRA_LOOKUP = "app.lexibox.desktop.LOOKUP" }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val text = intent?.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()?.trim()
    if (!text.isNullOrEmpty()) {
      val open = Intent(this, MainActivity::class.java)
      open.putExtra(EXTRA_LOOKUP, text.take(500))
      open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      startActivity(open)
    }
    finish()
  }
}
