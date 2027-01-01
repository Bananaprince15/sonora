package app.sonora.desktop

import androidx.media3.common.ParserException
import androidx.media3.datasource.cache.Cache
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class PlaybackReliabilityTest {

    @Test
    fun equalPowerGains_preservesEnergyAndEndpoints() {
        val (outStart, inStart) = CrossfadeEngine.equalPowerGains(0f)
        assertEquals(1f, outStart, 0.0001f)
        assertEquals(0f, inStart, 0.0001f)

        val (outEnd, inEnd) = CrossfadeEngine.equalPowerGains(1f)
        assertEquals(0f, outEnd, 0.0001f)
        assertEquals(1f, inEnd, 0.0001f)

        for (step in 0..10) {
            val t = step / 10f
            val (o, i) = CrossfadeEngine.equalPowerGains(t)
            val energy = o * o + i * i
            assertTrue("Energy should stay ~1.0 at t=$t but was $energy", abs(energy - 1f) < 0.001f)
        }
    }

    @Test
    fun shouldBypassForAlbumGapless_respectsCrossfadeAndConsecutiveAlbumTracks() {
        val t1 = AndroidQueueTrack(
            id = "a1",
            title = "Track 1",
            artistName = "Artist",
            albumTitle = "Masterpiece",
            sourceUri = "sonora://pending/a1",
            artworkPath = null,
            durationMs = 200_000L,
            trackNumber = 1
        )
        val t2SameAlbum = t1.copy(id = "a2", title = "Track 2", sourceUri = "sonora://pending/a2", trackNumber = 2)
        val t3OtherAlbum = t1.copy(id = "b1", title = "Other", albumTitle = "Different", sourceUri = "sonora://pending/b1", trackNumber = 1)

        assertTrue(CrossfadeEngine.shouldBypassForAlbumGapless(true, 0, t1, t2SameAlbum))
        assertTrue(CrossfadeEngine.shouldBypassForAlbumGapless(true, 9_000, t1, t2SameAlbum))
        assertFalse(CrossfadeEngine.shouldBypassForAlbumGapless(false, 9_000, t1, t2SameAlbum))
        assertFalse(CrossfadeEngine.shouldBypassForAlbumGapless(true, 9_000, t1, t3OtherAlbum))
    }

    @Test
    fun buildCacheKey_separatesCodecsForSameTrackId() {
        val opusKey = SonoraMediaCache.buildCacheKey("itunes:12345", "opus")
        val aac320Key = SonoraMediaCache.buildCacheKey("itunes:12345", "aac320")
        assertNotEquals(opusKey, aac320Key)
        assertTrue(opusKey.startsWith("sonora_itunes:12345_"))
        assertTrue(aac320Key.startsWith("sonora_itunes:12345_"))
    }

    @Test
    fun formatCauseChain_and_isCacheOrFormatOrHttpError_detectsCorruptAndExpiredErrors() {
        val cacheErr = Cache.CacheException("Corrupt span")
        val wrappedCache = java.io.IOException("Cache read failed", cacheErr)
        assertTrue(SonoraPlaybackService.isCacheOrFormatOrHttpError(wrappedCache))
        val chain = SonoraPlaybackService.formatCauseChain(wrappedCache)
        assertTrue(chain.contains("IOException"))
        assertTrue(chain.contains("CacheException"))

        val parserErr = ParserException.createForMalformedContainer("Invalid header", null)
        assertTrue(SonoraPlaybackService.isCacheOrFormatOrHttpError(parserErr))

        val nestedParser = RuntimeException("Loader error", parserErr)
        assertTrue(SonoraPlaybackService.isCacheOrFormatOrHttpError(nestedParser))

        val benign = IllegalStateException("unrelated")
        assertFalse(SonoraPlaybackService.isCacheOrFormatOrHttpError(benign))
    }

    @Test
    fun sanitizePersistedSourceUri_stripsEphemeralHttpUrlsAndKeepsLocalFiles() {
        val gvUrl = "https://rr3---sn-abcd.googlevideo.com/videoplayback?expire=12345"
        assertEquals(
            "sonora://pending/itunes:99",
            SonoraPlaybackService.sanitizePersistedSourceUri("itunes:99", gvUrl, "catalog")
        )
        assertEquals(
            "file:///data/user/0/app.sonora.desktop/files/offline/t1.opus",
            SonoraPlaybackService.sanitizePersistedSourceUri(
                "t1",
                "file:///data/user/0/app.sonora.desktop/files/offline/t1.opus",
                "offline"
            )
        )
        assertEquals(
            "content://media/external/audio/media/42",
            SonoraPlaybackService.sanitizePersistedSourceUri(
                "local:42",
                "content://media/external/audio/media/42",
                "local"
            )
        )
        assertEquals(
            "https://navidrome.home/rest/stream?id=7",
            SonoraPlaybackService.sanitizePersistedSourceUri(
                "sub:7",
                "https://navidrome.home/rest/stream?id=7",
                "subsonic"
            )
        )
    }
}
