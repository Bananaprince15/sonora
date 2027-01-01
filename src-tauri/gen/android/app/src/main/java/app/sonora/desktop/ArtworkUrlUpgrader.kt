package app.sonora.desktop

/**
 * Resolution tiers used across SONORA so scrolling lists decode lightweight thumbnails
 * while hero screens (Artist Detail, Album Detail, Now Playing) always load full-resolution art.
 */
enum class ArtworkTier(val targetPx: Int) {
    THUMB(240),
    CARD(500),
    HERO(1400)
}

/**
 * Centralized highest-quality original artwork URL upgrader covering Apple/iTunes (`mzstatic.com`),
 * Deezer (`dzcdn.net`), Google/YouTube Music (`lh3.googleusercontent.com`, `yt3.ggpht.com`,
 * `yt3.googleusercontent.com`), YouTube thumbnails (`i.ytimg.com`), and OpenSubsonic.
 */
object ArtworkUrlUpgrader {
    private val MZSTATIC_DIM_REGEX = Regex(
        """/\d{2,4}x\d{2,4}(?:bb|cc|sr|bf|ac)?[^/]*\.(?:jpg|jpeg|png|webp)""",
        RegexOption.IGNORE_CASE
    )
    private val DEEZER_DIM_REGEX = Regex(
        """/\d{2,4}x\d{2,4}-\d+-\d+-\d+-\d+\.(?:jpg|jpeg|png|webp)""",
        RegexOption.IGNORE_CASE
    )
    private val GOOGLE_SIZE_REGEX = Regex(
        """=(?:s\d+|w\d+-h\d+)[^&"\s]*""",
        RegexOption.IGNORE_CASE
    )
    private val YT_THUMB_VARIANT_REGEX = Regex(
        """(/vi(?:_webp)?/[^/?#]+/)[^/?#]+""",
        RegexOption.IGNORE_CASE
    )
    private val LETTERBOX_YT_REGEX = Regex(
        """/vi(?:_webp)?/[^/?#]+/(?:hqdefault|sddefault|mqdefault|default)\.(?:jpg|webp)""",
        RegexOption.IGNORE_CASE
    )
    private val SUBSONIC_SIZE_REGEX = Regex(
        """([?&]size=)\d+""",
        RegexOption.IGNORE_CASE
    )

    fun isPlaceholderPortrait(url: String?): Boolean {
        if (url.isNullOrBlank()) return true
        val lower = url.trim().lowercase()
        return lower.contains("/artist//") ||
            lower.contains("d41d8cd98f00b204e9800998ecf8427e") ||
            lower.contains("/default.") ||
            lower.contains("/default_") ||
            lower.contains("apple-music") ||
            lower.contains("music-icon") ||
            lower.contains("og-image-default") ||
            lower.contains("default_artist") ||
            lower.contains("apple.com/assets/") ||
            lower.endsWith("/default")
    }

    fun isLetterboxedYouTubeThumbnail(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        val lower = url.lowercase()
        if (!lower.contains("i.ytimg.com") && !lower.contains("img.youtube.com")) return false
        return LETTERBOX_YT_REGEX.containsMatchIn(lower)
    }

    fun upgrade(
        rawUrl: String?,
        tier: ArtworkTier,
        isArtistPortrait: Boolean = false
    ): String? {
        if (rawUrl.isNullOrBlank()) return null
        val trimmed = rawUrl.trim()
        if (trimmed.isEmpty()) return null
        if (isArtistPortrait && isPlaceholderPortrait(trimmed)) return null

        val lower = trimmed.lowercase()

        // 1. Apple Music / iTunes (mzstatic.com)
        if (lower.contains("mzstatic.com")) {
            val replacement = when (tier) {
                ArtworkTier.THUMB -> "/240x240bb.jpg"
                ArtworkTier.CARD -> "/500x500bb.jpg"
                ArtworkTier.HERO -> if (isArtistPortrait) "/1400x1400cc.jpg" else "/1400x1400bb.jpg"
            }
            return if (MZSTATIC_DIM_REGEX.containsMatchIn(trimmed)) {
                trimmed.replace(MZSTATIC_DIM_REGEX, replacement)
            } else {
                trimmed
            }
        }

        // 2. Deezer (e-cdns-images.dzcdn.net / cdn-images.dzcdn.net)
        if (lower.contains("dzcdn.net")) {
            val replacement = when (tier) {
                ArtworkTier.THUMB -> "/250x250-000000-80-0-0.jpg"
                ArtworkTier.CARD -> "/500x500-000000-80-0-0.jpg"
                ArtworkTier.HERO -> "/1000x1000-000000-80-0-0.jpg"
            }
            return if (DEEZER_DIM_REGEX.containsMatchIn(trimmed)) {
                trimmed.replace(DEEZER_DIM_REGEX, replacement)
            } else {
                trimmed
            }
        }

        // 3. Google / YouTube Music portraits & album covers
        if (
            lower.contains("lh3.googleusercontent.com") ||
            lower.contains("yt3.ggpht.com") ||
            lower.contains("yt3.googleusercontent.com")
        ) {
            val param = when (tier) {
                ArtworkTier.THUMB -> "=s240-c-k-c0x00ffffff-no-rj"
                ArtworkTier.CARD -> "=s544-c-k-c0x00ffffff-no-rj"
                ArtworkTier.HERO -> "=s1600-c-k-c0x00ffffff-no-rj"
            }
            return when {
                GOOGLE_SIZE_REGEX.containsMatchIn(trimmed) ->
                    trimmed.replace(GOOGLE_SIZE_REGEX, param)
                !trimmed.contains("=") && !trimmed.contains("?") ->
                    "$trimmed$param"
                else -> trimmed
            }
        }

        // 4. YouTube Video Thumbnails (i.ytimg.com / img.youtube.com)
        if (lower.contains("i.ytimg.com") || lower.contains("img.youtube.com")) {
            val variant = if (tier == ArtworkTier.THUMB) "hqdefault.jpg" else "maxresdefault.jpg"
            if (YT_THUMB_VARIANT_REGEX.containsMatchIn(trimmed)) {
                return trimmed.replace(YT_THUMB_VARIANT_REGEX, "$1$variant")
            }
        }

        // 5. OpenSubsonic / Navidrome getCoverArt
        if (lower.contains("/rest/getcoverart")) {
            return if (SUBSONIC_SIZE_REGEX.containsMatchIn(trimmed)) {
                trimmed.replace(SUBSONIC_SIZE_REGEX, "$1${tier.targetPx}")
            } else {
                val sep = if (trimmed.contains("?")) "&" else "?"
                "$trimmed${sep}size=${tier.targetPx}"
            }
        }

        // 6. Hearthis legacy thumbnails
        if (lower.contains("img.hearthis.at")) {
            return if (tier == ArtworkTier.THUMB) {
                trimmed.replace("w500_h500", "w200_h200")
            } else {
                trimmed.replace("w200_h200", "w500_h500")
            }
        }

        return trimmed
    }

    /** Fallback full-res candidate when a 1400px mzstatic or maxresdefault YouTube asset returns 404. */
    fun fallbackHeroUrl(primaryUrl: String?): String? {
        if (primaryUrl.isNullOrBlank()) return null
        val lower = primaryUrl.lowercase()
        if (lower.contains("mzstatic.com") && (lower.contains("1400x1400bb") || lower.contains("1400x1400cc"))) {
            return primaryUrl.replace(
                Regex("""1400x1400(?:bb|cc)""", RegexOption.IGNORE_CASE),
                "1000x1000bb"
            )
        }
        if ((lower.contains("i.ytimg.com") || lower.contains("img.youtube.com")) && lower.contains("maxresdefault.jpg")) {
            return primaryUrl.replace("maxresdefault.jpg", "sddefault.jpg", ignoreCase = true)
        }
        return null
    }
}
