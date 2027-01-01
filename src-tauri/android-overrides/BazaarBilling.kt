package app.lexibox.desktop

import androidx.activity.ComponentActivity
import ir.cafebazaar.poolakey.Connection
import ir.cafebazaar.poolakey.Payment
import ir.cafebazaar.poolakey.config.PaymentConfiguration
import ir.cafebazaar.poolakey.config.SecurityCheck
import ir.cafebazaar.poolakey.entity.PurchaseInfo
import ir.cafebazaar.poolakey.request.PurchaseRequest
import org.json.JSONArray
import org.json.JSONObject

// Cafe Bazaar in-app purchase. The app's server checks every purchase with Bazaar before it gives anything,
// so no local signature check (and no key inside the app) is needed.
// Every answer goes back to the page with the request id it was asked with.
class BazaarBilling(private val activity: ComponentActivity, private val send: (String) -> Unit) {
  private var payment: Payment? = null
  private var connection: Connection? = null
  private var connected = false
  private val waiting = mutableListOf<Pair<() -> Unit, (Throwable) -> Unit>>()

  private fun withBazaar(id: String, work: (Payment) -> Unit) {
    activity.runOnUiThread {
      val fail: (Throwable) -> Unit = { e -> error(id, e) }
      try {
        val p = payment ?: Payment(activity.applicationContext,
          PaymentConfiguration(SecurityCheck.Disable, false)).also { payment = it }
        val run: () -> Unit = { try { work(p) } catch (e: Throwable) { fail(e) } }
        if (connected) {
          run()
        } else {
          waiting.add(Pair(run, fail))
          if (waiting.size == 1) connect(p)
        }
      } catch (e: Throwable) {
        fail(e)
      }
    }
  }

  private fun connect(p: Payment) {
    connection = p.connect {
      connectionSucceed {
        connected = true
        val list = waiting.toList()
        waiting.clear()
        list.forEach { it.first() }
      }
      connectionFailed { e ->
        connected = false
        val list = waiting.toList()
        waiting.clear()
        list.forEach { it.second(e) }
      }
      disconnected { connected = false }
    }
  }

  fun buy(id: String, sku: String) = withBazaar(id) { p ->
    p.purchaseProduct(activity.activityResultRegistry, PurchaseRequest(productId = sku)) {
      purchaseSucceed { info -> reply(id, "ok", JSONObject().put("purchase", json(info))) }
      purchaseCanceled { reply(id, "cancel", JSONObject()) }
      purchaseFailed { e -> error(id, e) }
      failedToBeginFlow { e -> error(id, e) }
    }
  }

  fun purchases(id: String) = withBazaar(id) { p ->
    p.getPurchasedProducts {
      querySucceed { list ->
        val out = JSONArray()
        list.forEach { out.put(json(it)) }
        reply(id, "ok", JSONObject().put("purchases", out))
      }
      queryFailed { e -> error(id, e) }
    }
  }

  fun consume(id: String, token: String) = withBazaar(id) { p ->
    p.consumeProduct(token) {
      consumeSucceed { reply(id, "ok", JSONObject()) }
      consumeFailed { e -> error(id, e) }
    }
  }

  fun prices(id: String, skus: List<String>) = withBazaar(id) { p ->
    p.getInAppSkuDetails(skus) {
      getSkuDetailsSucceed { list ->
        val out = JSONObject()
        list.forEach { out.put(it.sku, it.price) }
        reply(id, "ok", JSONObject().put("prices", out))
      }
      getSkuDetailsFailed { e -> error(id, e) }
    }
  }

  fun close() {
    try { connection?.disconnect() } catch (e: Throwable) { /* already closed */ }
  }

  private fun json(i: PurchaseInfo) = JSONObject().put("sku", i.productId).put("token", i.purchaseToken)

  private fun error(id: String, e: Throwable) {
    val name = e.javaClass.simpleName
    reply(id, "error", JSONObject().put("error", name).put("message", e.message ?: name))
  }

  private fun reply(id: String, status: String, data: JSONObject) {
    send(data.put("id", id).put("status", status).toString())
  }
}
