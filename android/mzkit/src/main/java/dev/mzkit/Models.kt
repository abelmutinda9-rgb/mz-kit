package dev.mzkit

import org.json.JSONArray
import org.json.JSONObject

/** One playable link returned by the engine. */
data class MzStream(
    val url: String,
    val type: String,               // "hls" | "file" | "dash"
    val quality: String,
    val source: String,             // which plugin found it
    val headers: Map<String, String>,
    val subtitles: List<MzSubtitle>,
    val durationSec: Double?,
    val live: MzLive?,
    val drm: MzDrm? = null,          // locked video: play with the phone's own Widevine / ClearKey
) {
    val isHls get() = type == "hls" || url.contains(".m3u8", ignoreCase = true)

    companion object {
        fun from(o: JSONObject) = MzStream(
            url = o.optString("url"),
            type = o.optString("type", "file"),
            quality = o.optString("quality", "Auto"),
            source = o.optString("source", ""),
            headers = o.optJSONObject("headers").toStringMap(),
            subtitles = o.optJSONArray("subtitles").mapObjects { s ->
                MzSubtitle(s.optString("url", s.optString("file")), s.optString("lang", s.optString("label", "")))
            }.filter { it.url.isNotEmpty() },
            durationSec = if (o.has("duration") && !o.isNull("duration")) o.optDouble("duration") else null,
            live = o.optJSONObject("live")?.let {
                MzLive(unwrap = it.optBoolean("unwrap"), refresh = it.optBoolean("refresh"), expiresAt = it.optString("expiresAt").ifEmpty { null })
            },
            drm = o.optJSONObject("drm")?.let {
                MzDrm(scheme = it.optString("scheme", "widevine"), licenseUrl = it.optString("licenseUrl").ifEmpty { null },
                    headers = it.optJSONObject("headers").toStringMap(), clearKeys = it.optJSONObject("keys").toStringMap())
            },
        )
    }
}

/**
 * DRM details for a locked stream. The phone's own Widevine (or ClearKey) unlocks it;
 * the engine never handles keys for Widevine. [clearKeys] is kid->key (hex) for ClearKey only.
 */
data class MzDrm(val scheme: String, val licenseUrl: String?, val headers: Map<String, String>, val clearKeys: Map<String, String>)

data class MzSubtitle(val url: String, val language: String)

/** Live-stream hints: [unwrap] = segments may be hidden inside images, [refresh] = link expires, re-resolve. */
data class MzLive(val unwrap: Boolean, val refresh: Boolean, val expiresAt: String?)

/** A live channel merged across every live source. */
data class MzChannel(
    val key: String,
    val name: String,
    val group: String?,
    val logo: String?,
    val sources: List<MzChannelSource>,
    /** "sports", "kids", "news", "movies", "entertainment", "documentary", "music", ... */
    val category: String? = null,
    /** ISO country code ("KE", "GB") or null for international channels. */
    val country: String? = null,
    val countryName: String? = null,
    val language: String? = null,
    /** The engine's own record; pass it back unchanged (e.g. to save and restore a channel). */
    val raw: JSONObject,
) {
    companion object {
        private fun JSONObject.str(k: String) = optString(k).ifEmpty { null }?.takeIf { it != "null" }
        fun from(o: JSONObject) = MzChannel(
            key = o.optString("key"),
            name = o.optString("name"),
            group = o.str("group"),
            logo = o.str("logo"),
            sources = o.optJSONArray("sources").mapObjects { MzChannelSource(it.optString("source"), it.optString("channelId")) },
            category = o.str("category"),
            country = o.str("country"),
            countryName = o.str("countryName"),
            language = o.str("language"),
            raw = o,
        )
    }
}

data class MzChannelSource(val source: String, val channelId: String)

/** What to look up: kind is "movie", "tv", "anime" or "live". */
data class MzRequest(
    val kind: String,
    val tmdbId: String? = null,
    val imdbId: String? = null,
    val title: String? = null,
    val year: Int? = null,
    val season: Int? = null,
    val episode: Int? = null,
    val anilistId: String? = null,
    val channelId: String? = null,
    val extra: Map<String, Any?> = emptyMap(),
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("kind", kind)
        tmdbId?.let { put("tmdbId", it) }
        imdbId?.let { put("imdbId", it) }
        title?.let { put("title", it) }
        year?.let { put("year", it) }
        season?.let { put("season", it) }
        episode?.let { put("episode", it) }
        anilistId?.let { put("anilistId", it) }
        channelId?.let { put("channelId", it) }
        extra.forEach { (k, v) -> put(k, v) }
    }
}

internal fun JSONObject?.toStringMap(): Map<String, String> {
    if (this == null) return emptyMap()
    val m = LinkedHashMap<String, String>()
    keys().forEach { k -> if (!isNull(k)) m[k] = optString(k) }
    return m
}

internal fun <T> JSONArray?.mapObjects(f: (JSONObject) -> T): List<T> {
    if (this == null) return emptyList()
    return (0 until length()).mapNotNull { optJSONObject(it)?.let(f) }
}
