package dev.mzkit

import android.annotation.SuppressLint
import android.content.Context
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

/** Opens a page in a hidden browser and returns the first request whose URL matches. */
internal object Sniffer {
    @SuppressLint("SetJavaScriptEnabled")
    suspend fun sniff(context: Context, p: JSONObject): String? {
        val url = p.getString("url")
        val referer = p.optString("referer").ifEmpty { null }
        val match = Regex(p.optString("match", "\\.m3u8"), RegexOption.IGNORE_CASE)
        val timeout = p.optLong("timeoutMs", 12_000)
        val found = CompletableDeferred<String>()
        var wv: WebView? = null
        withContext(Dispatchers.Main) {
            wv = WebView(context).apply {
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.mediaPlaybackRequiresUserGesture = false
                webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                        val u = request.url.toString()
                        if (match.containsMatchIn(u)) found.complete(u)
                        return null
                    }
                }
                loadUrl(url, referer?.let { mapOf("Referer" to it) } ?: emptyMap())
            }
        }
        val result = withTimeoutOrNull(timeout) { found.await() }
        withContext(Dispatchers.Main) { wv?.stopLoading(); wv?.destroy() }
        return result
    }

    /**
     * Opens a page in a hidden browser so it can pass a bot check (Cloudflare,
     * DDoS-Guard), then returns that site's cookies and the browser's
     * User-Agent, so the engine can call the site's API directly with them.
     * Finishes when the page stops looking like a challenge, or at the time limit.
     */
    @SuppressLint("SetJavaScriptEnabled")
    suspend fun cookies(context: Context, p: JSONObject): JSONObject {
        val url = p.getString("url")
        val timeout = p.optLong("timeoutMs", 15_000)
        val challenge = Regex(p.optString("challenge", "just a moment|checking your browser|ddos-guard|cf-chl|challenge"), RegexOption.IGNORE_CASE)
        val done = CompletableDeferred<Unit>()
        var wv: WebView? = null
        var ua = ""
        withContext(Dispatchers.Main) {
            CookieManager.getInstance().setAcceptCookie(true)
            wv = WebView(context).apply {
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                ua = settings.userAgentString
                CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView, u: String) {
                        view.evaluateJavascript("(document.title||'')+' '+(document.body?document.body.innerText.slice(0,400):'')") { t ->
                            if (!challenge.containsMatchIn(t ?: "")) done.complete(Unit)
                        }
                    }
                }
                loadUrl(url)
            }
        }
        withTimeoutOrNull(timeout) { done.await() }
        val cookie = withContext(Dispatchers.Main) {
            val c = CookieManager.getInstance().getCookie(url) ?: ""
            CookieManager.getInstance().flush(); wv?.stopLoading(); wv?.destroy(); c
        }
        return JSONObject().put("cookie", cookie).put("ua", ua).put("passed", done.isCompleted)
    }
}
