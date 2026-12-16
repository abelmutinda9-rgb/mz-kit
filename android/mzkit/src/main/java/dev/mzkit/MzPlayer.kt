@file:androidx.annotation.OptIn(markerClass = [androidx.media3.common.util.UnstableApi::class])
package dev.mzkit

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.dash.DashMediaSource
import androidx.media3.exoplayer.drm.DefaultDrmSessionManager
import androidx.media3.exoplayer.drm.DefaultDrmSessionManagerProvider
import androidx.media3.exoplayer.drm.FrameworkMediaDrm
import androidx.media3.exoplayer.drm.LocalMediaDrmCallback
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import okhttp3.OkHttpClient
import java.io.ByteArrayOutputStream

/** Playback helpers for engine links (Media3 / ExoPlayer). */
object MzPlayer {
    private const val UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

    /** Media source that sends the link's required headers and fixes disguised live segments. */
    fun mediaSource(stream: MzStream, http: OkHttpClient = OkHttpClient()): MediaSource {
        val ua = stream.headers.entries.firstOrNull { it.key.equals("user-agent", true) }?.value ?: UA
        val headers = stream.headers.filterKeys { !it.equals("user-agent", true) }
        val base = OkHttpDataSource.Factory(http).setUserAgent(ua).setDefaultRequestProperties(headers)
        val factory: DataSource.Factory = if (stream.live?.unwrap == true) UnwrapDataSource.Factory(base) else base
        val drm = stream.drm
        val isDash = stream.type == "dash" || stream.url.contains(".mpd", ignoreCase = true)
        val item = MediaItem.Builder().setUri(stream.url).apply {
            if (stream.isHls) setMimeType(MimeTypes.APPLICATION_M3U8)
            if (isDash) setMimeType(MimeTypes.APPLICATION_MPD)
            // Widevine: the phone's own Widevine asks the channel's license server for the key.
            if (drm != null && drm.scheme.equals("widevine", true) && drm.licenseUrl != null) {
                setDrmConfiguration(MediaItem.DrmConfiguration.Builder(C.WIDEVINE_UUID)
                    .setLicenseUri(drm.licenseUrl).setLicenseRequestHeaders(drm.headers).build())
            }
            if (stream.subtitles.isNotEmpty()) setSubtitleConfigurations(stream.subtitles.map { s ->
                MediaItem.SubtitleConfiguration.Builder(Uri.parse(s.url))
                    .setMimeType(if (s.url.contains(".srt", true)) MimeTypes.APPLICATION_SUBRIP else MimeTypes.TEXT_VTT)
                    .setLanguage(s.language).setLabel(s.language).build()
            })
        }.build()
        val drmProvider = DefaultDrmSessionManagerProvider().apply { setDrmHttpDataSourceFactory(base) }
        val clearKey = drm?.takeIf { it.scheme.equals("clearkey", true) && it.clearKeys.isNotEmpty() }
        return when {
            isDash && clearKey != null -> DashMediaSource.Factory(factory)
                .setDrmSessionManagerProvider { clearKeyManager(clearKey.clearKeys) }.createMediaSource(item)
            isDash -> DashMediaSource.Factory(factory).setDrmSessionManagerProvider(drmProvider).createMediaSource(item)
            stream.isHls -> HlsMediaSource.Factory(factory).setDrmSessionManagerProvider(drmProvider).createMediaSource(item)
            else -> ProgressiveMediaSource.Factory(factory).createMediaSource(item)
        }
    }

    /** When a stream has several audio or subtitle tracks, pick these languages first (default English). */
    fun preferLanguages(player: ExoPlayer, languages: List<String> = listOf("en")) {
        if (languages.isEmpty()) return
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setPreferredAudioLanguages(*languages.toTypedArray())
            .setPreferredTextLanguages(*languages.toTypedArray())
            .build()
    }

    /** ClearKey: keys come with the stream (kid -> key, hex), played locally by the phone. */
    private fun clearKeyManager(keys: Map<String, String>): DefaultDrmSessionManager {
        fun b64(hex: String): String = android.util.Base64.encodeToString(
            hex.chunked(2).map { it.toInt(16).toByte() }.toByteArray(),
            android.util.Base64.URL_SAFE or android.util.Base64.NO_PADDING or android.util.Base64.NO_WRAP)
        val list = keys.entries.joinToString(",") { (kid, k) -> "{\"kty\":\"oct\",\"kid\":\"${b64(kid)}\",\"k\":\"${b64(k)}\"}" }
        val json = "{\"keys\":[$list],\"type\":\"temporary\"}".toByteArray()
        return DefaultDrmSessionManager.Builder()
            .setUuidAndExoMediaDrmProvider(C.CLEARKEY_UUID, FrameworkMediaDrm.DEFAULT_PROVIDER)
            .build(LocalMediaDrmCallback(json))
    }

    /**
     * Plays the first link immediately and silently moves to the next one if it
     * fails, keeping the position. The user never sees a source list.
     */
    fun play(player: ExoPlayer, streams: List<MzStream>, http: OkHttpClient = OkHttpClient(), startMs: Long = 0,
             languages: List<String> = listOf("en"), onAllFailed: () -> Unit = {}): Player.Listener {
        preferLanguages(player, languages)
        var index = 0
        fun load(at: Long) {
            player.setMediaSource(mediaSource(streams[index], http), at)
            player.prepare(); player.playWhenReady = true
        }
        val listener = object : Player.Listener {
            override fun onPlayerError(error: PlaybackException) {
                val pos = player.currentPosition.coerceAtLeast(0)
                if (++index < streams.size) load(pos) else { player.removeListener(this); onAllFailed() }
            }
        }
        if (streams.isEmpty()) { onAllFailed(); return listener }
        player.addListener(listener)
        load(startMs)
        return listener
    }
}

/**
 * Some live sources hide the MPEG-TS video inside images (PNG / WebP), so a
 * normal player shows a black screen. This reads each piece and pulls the real
 * video out. Same methods as EasyProxy's server (proxy_core.py):
 * PNG iTXt "payload-N" chunks (Matchora), bytes after PNG IEND or in the WebP
 * EXIF chunk (DaddyLive), TIKTIKPX / TIKTIKTSGZ / TIKTIKRAW payloads in the
 * file or its pixels, and finally a scan for TS packets.
 * Playlists and normal pieces pass through unchanged.
 */
class UnwrapDataSource(private val upstream: DataSource) : DataSource {
    class Factory(private val base: DataSource.Factory) : DataSource.Factory {
        override fun createDataSource(): DataSource = UnwrapDataSource(base.createDataSource())
    }

    private var data: ByteArray = ByteArray(0)
    private var pos = 0
    private var uri: Uri? = null

    override fun addTransferListener(transferListener: TransferListener) = upstream.addTransferListener(transferListener)

    override fun open(dataSpec: DataSpec): Long {
        uri = dataSpec.uri
        upstream.open(dataSpec)
        val out = ByteArrayOutputStream()
        val buf = ByteArray(64 * 1024)
        try {
            while (true) {
                val n = upstream.read(buf, 0, buf.size)
                if (n == C.RESULT_END_OF_INPUT) break
                out.write(buf, 0, n)
            }
        } finally { upstream.close() }
        val raw = out.toByteArray()
        data = if (dataSpec.position == 0L) (Unwrap.ts(raw) ?: raw) else raw
        pos = 0
        return data.size.toLong()
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (pos >= data.size) return C.RESULT_END_OF_INPUT
        val n = minOf(length, data.size - pos)
        System.arraycopy(data, pos, buffer, offset, n)
        pos += n
        return n
    }

    override fun getUri(): Uri? = uri
    override fun getResponseHeaders(): Map<String, List<String>> = upstream.responseHeaders
    override fun close() { data = ByteArray(0); pos = 0 }
}

/** Pulls MPEG-TS out of image-wrapped live pieces. Returns null when there is nothing to change. */
object Unwrap {
    private fun u8(b: ByteArray, i: Int) = b[i].toInt() and 0xff
    private fun be32(b: ByteArray, i: Int) = (u8(b, i) shl 24) or (u8(b, i + 1) shl 16) or (u8(b, i + 2) shl 8) or u8(b, i + 3)
    private fun le32(b: ByteArray, i: Int) = u8(b, i) or (u8(b, i + 1) shl 8) or (u8(b, i + 2) shl 16) or (u8(b, i + 3) shl 24)
    private fun isTs(b: ByteArray?) = b != null && b.size > 188 && u8(b, 0) == 0x47 && u8(b, 188) == 0x47
    private fun startsWith(b: ByteArray, s: String) = b.size >= s.length && s.indices.all { u8(b, it) == s[it].code }
    private fun find(b: ByteArray, pat: ByteArray, from: Int = 0): Int {
        outer@ for (i in from..b.size - pat.size) { for (j in pat.indices) if (b[i + j] != pat[j]) continue@outer; return i }
        return -1
    }
    private val PNG = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)

    fun ts(b: ByteArray): ByteArray? {
        if (b.size < 400 || isTs(b) || startsWith(b, "#EXTM3U")) return null
        if (startsWith(b, "RIFF") && b.size > 12 && String(b, 8, 4, Charsets.ISO_8859_1) == "WEBP") webpExif(b)?.let { return it }
        if (b.size > 8 && b.copyOfRange(0, 8).contentEquals(PNG)) {
            pngItxt(b)?.let { return it }
            pngTrailing(b)?.let { return it }
            pixels(b)?.let { p -> magics(p)?.let { return it }; scan(p)?.let { if (it.size > 188 * 4) return it } }
        }
        magics(b)?.let { return it }
        return scan(b)
    }

    private fun pngItxt(b: ByteArray): ByteArray? {
        var off = 8
        val parts = ArrayList<Triple<Int, Int, ByteArray>>()
        while (off + 12 <= b.size) {
            val len = be32(b, off); val kind = String(b, off + 4, 4, Charsets.ISO_8859_1)
            val s = off + 8; val e = s + len
            if (len < 0 || e + 4 > b.size) break
            if (kind == "iTXt") {
                val chunk = b.copyOfRange(s, e)
                val z = chunk.indexOf(0)
                if (z > 8 && startsWith(chunk, "payload-")) try {
                    val idx = String(chunk, 8, z - 8, Charsets.ISO_8859_1).toInt()
                    val c = u8(chunk, z + 1)
                    var z2 = -1; for (i in z + 3 until chunk.size) if (chunk[i].toInt() == 0) { z2 = i; break }
                    var z3 = -1; if (z2 >= 0) for (i in z2 + 1 until chunk.size) if (chunk[i].toInt() == 0) { z3 = i; break }
                    if (z3 >= 0) parts.add(Triple(idx, c, chunk.copyOfRange(z3 + 1, chunk.size)))
                } catch (_: Exception) {}
            }
            if (kind == "IEND") break
            off = e + 4
        }
        if (parts.isEmpty()) return null
        parts.sortBy { it.first }
        val all = ByteArrayOutputStream()
        for ((_, c, d) in parts) all.write(if (c == 1) inflate(d) ?: return null else d)
        return try { android.util.Base64.decode(all.toByteArray(), android.util.Base64.DEFAULT).takeIf { isTs(it) } } catch (_: Exception) { null }
    }

    private fun pngTrailing(b: ByteArray): ByteArray? {
        var off = 8
        while (off + 8 <= b.size) {
            val len = be32(b, off); val kind = String(b, off + 4, 4, Charsets.ISO_8859_1)
            if (len < 0 || len > b.size - off) return null
            off += 12 + len
            if (kind == "IEND") return if (off < b.size) b.copyOfRange(off, b.size).takeIf { isTs(it) } else null
        }
        return null
    }

    private fun webpExif(b: ByteArray): ByteArray? {
        var off = 12
        while (off + 8 <= b.size) {
            val kind = String(b, off, 4, Charsets.ISO_8859_1); val len = le32(b, off + 4)
            off += 8
            if (len < 0 || off + len > b.size) return null
            if (kind == "EXIF") return b.copyOfRange(off, off + len).takeIf { isTs(it) }
            off += len + (len and 1)
        }
        return null
    }

    /** Image pixels as RGB bytes (some sources hide the video in the pixels). */
    private fun pixels(b: ByteArray): ByteArray? = try {
        val opts = android.graphics.BitmapFactory.Options().apply { inPreferredConfig = android.graphics.Bitmap.Config.ARGB_8888 }
        val bmp = android.graphics.BitmapFactory.decodeByteArray(b, 0, b.size, opts)
        if (bmp == null) null else {
            val px = IntArray(bmp.width * bmp.height); bmp.getPixels(px, 0, bmp.width, 0, 0, bmp.width, bmp.height); bmp.recycle()
            val out = ByteArray(px.size * 3)
            for (i in px.indices) { val p = px[i]; out[i * 3] = (p shr 16).toByte(); out[i * 3 + 1] = (p shr 8).toByte(); out[i * 3 + 2] = p.toByte() }
            out
        }
    } catch (_: Throwable) { null }

    private fun magics(b: ByteArray): ByteArray? {
        for (m in listOf("TIKTIKPX", "TIKTIKTSGZ")) {
            val i = find(b, m.toByteArray()); if (i < 0) continue
            val pay = b.copyOfRange(i + m.length, b.size)
            val gz = when {
                pay.size >= 6 && u8(pay, 4) == 0x1f && u8(pay, 5) == 0x8b -> { val l = be32(pay, 0); if (l in 2..pay.size - 4) pay.copyOfRange(4, 4 + l) else pay.copyOfRange(4, pay.size) }
                pay.size >= 2 && u8(pay, 0) == 0x1f && u8(pay, 1) == 0x8b -> pay
                else -> null
            }
            gunzip(gz)?.takeIf { isTs(it) }?.let { return it }
        }
        val r = find(b, "TIKTIKRAW".toByteArray())
        if (r >= 0) b.copyOfRange(r + 9, b.size).takeIf { isTs(it) }?.let { return it }
        return null
    }

    private fun syncAt(b: ByteArray, from: Int, packets: Int = 5): Int {
        var i = from
        while (i + 188 * (packets - 1) < b.size) {
            if (u8(b, i) == 0x47 && (1 until packets).all { u8(b, i + 188 * it) == 0x47 }) return i
            i++
        }
        return -1
    }

    /** First run of real TS packets; skips filler blocks between them. */
    private fun scan(b: ByteArray): ByteArray? {
        var p = syncAt(b, 0); if (p < 0) return null
        val out = ByteArrayOutputStream()
        while (p >= 0 && p + 188 <= b.size) {
            while (p + 188 <= b.size && u8(b, p) == 0x47) { out.write(b, p, 188); p += 188 }
            if (p + 188 > b.size) break
            p = syncAt(b, p)
        }
        return out.toByteArray().takeIf { it.size > 188 }
    }

    private fun inflate(d: ByteArray): ByteArray? {
        for (nowrap in listOf(false, true)) try {
            val inf = java.util.zip.Inflater(nowrap); inf.setInput(d)
            val out = ByteArrayOutputStream(); val buf = ByteArray(64 * 1024)
            while (!inf.finished()) { val n = inf.inflate(buf); if (n == 0 && (inf.needsInput() || inf.needsDictionary())) break; out.write(buf, 0, n) }
            inf.end(); if (out.size() > 0) return out.toByteArray()
        } catch (_: Exception) {}
        return null
    }

    private fun gunzip(d: ByteArray?): ByteArray? = if (d == null) null else try {
        java.util.zip.GZIPInputStream(d.inputStream()).use { it.readBytes() }
    } catch (_: Exception) { null }
}
