package app.sonora.desktop.data

/**
 * Splits multi-artist credit strings into individual clickable artist names while
 * preserving canonical group/duo names containing `&`, `,`, `+`, or `x`.
 */
object ArtistCreditParser {
    private val CANONICAL_EXCEPTIONS = listOf(
        "Crosby, Stills, Nash & Young",
        "Crosby, Stills & Nash",
        "Tom Petty & The Heartbreakers",
        "Nick Cave & The Bad Seeds",
        "Florence + The Machine",
        "Florence and the Machine",
        "The Mamas & The Papas",
        "Sly & The Family Stone",
        "Macklemore & Ryan Lewis",
        "Peter, Paul and Mary",
        "Angus & Julia Stone",
        "Cigarettes After Sex",
        "Belle and Sebastian",
        "Of Monsters and Men",
        "Panic! At The Disco",
        "Twenty One Pilots",
        "Simon & Garfunkel",
        "Tyler, The Creator",
        "Earth, Wind & Fire",
        "Ike & Tina Turner",
        "Tears for Fears",
        "Above & Beyond",
        "Mumford & Sons",
        "Chase & Status",
        "Kool & The Gang",
        "Tegan and Sara",
        "Brooks & Dunn",
        "Hall & Oates",
        "Sonny & Cher",
        "She & Him",
        "AC/DC"
    )

    private val FEAT_BRACKET_REGEX = Regex(
        """[\(\[]\s*(?:feat\.?|ft\.?|featuring|with)\s+([^\)\]]+)[\)\]]""",
        RegexOption.IGNORE_CASE
    )
    private val SPLIT_REGEX = Regex(
        """\s*(?:,|&|\+|\u00D7|\b(?:feat\.?|ft\.?|featuring|with|x)\b)\s*""",
        RegexOption.IGNORE_CASE
    )
    private val STRAY_PUNCT_REGEX = Regex("""^[\s,;&+(\[\]]+|[\s,;&+)\]]+$""")

    fun splitArtists(raw: String?): List<String> {
        if (raw.isNullOrBlank()) return emptyList()
        var working = raw.trim()

        // 1. Protect canonical group names containing punctuation/conjunctions
        val restoredTokens = mutableMapOf<String, String>()
        CANONICAL_EXCEPTIONS.forEachIndexed { idx, canonical ->
            val token = "__SONORA_ARTIST_EXC_${idx}__"
            val regex = Regex(Regex.escape(canonical), RegexOption.IGNORE_CASE)
            if (regex.containsMatchIn(working)) {
                restoredTokens[token] = canonical
                working = regex.replace(working, token)
            }
        }

        // 2. Convert parenthetical "(feat. Artist)" / "[ft. Artist]" cleanly into comma splits
        working = FEAT_BRACKET_REGEX.replace(working) { match ->
            ", ${match.groupValues[1]}"
        }

        // 3. Split on multi-artist delimiters (leaving protected canonical tokens intact)
        val rawParts = working.split(SPLIT_REGEX)
        val seen = linkedSetOf<String>()
        val result = mutableListOf<String>()
        for (part in rawParts) {
            var restored = part
            restoredTokens.forEach { (token, canonical) ->
                restored = restored.replace(token, canonical)
            }
            val cleaned = restored.replace(STRAY_PUNCT_REGEX, "").replace(Regex("\\s+"), " ").trim()
            if (cleaned.length < 2 && cleaned.none { it.isLetterOrDigit() }) continue
            if (cleaned.isEmpty()) continue
            val dedupeKey = cleaned.lowercase()
            if (seen.add(dedupeKey)) {
                result.add(cleaned)
            }
        }
        return if (result.isEmpty()) listOf(raw.trim()) else result
    }
}
