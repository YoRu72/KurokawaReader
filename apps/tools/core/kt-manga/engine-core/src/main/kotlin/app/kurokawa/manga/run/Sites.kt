package app.kurokawa.manga.run

/** Which addresses belong together. The page decides alike: src/manga/sites.ts. */
object Sites {
    /** Hosts that many strangers share. */
    private val SHARED: Set<String> by lazy {
        Sites::class.java.getResourceAsStream("/shared-hosts.txt")?.use { it.readBytes().decodeToString() }.orEmpty().lineSequence().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("#") }.toSet()
    }

    /** «co.uk», «com.br», «ne.jp»: such a word before a country's two letters is part of the ending. */
    private val SECOND = setOf("ac", "co", "com", "edu", "go", "gob", "gov", "ne", "net", "nom", "or", "org")

    /** The same site: img.one.example and api.one.example are both one.example's. */
    fun near(a: String, b: String): Boolean = of(a) == of(b)

    /** The site a host belongs to. In doubt it is one of its own. */
    fun of(host: String): String {
        val h = host.lowercase().removeSuffix(".").let { if (it.startsWith("www.") && it.count { c -> c == '.' } > 1) it.drop(4) else it }
        val parts = h.split('.')
        if (parts.size < 3 || h.contains(':') || parts.all { p -> p.all(Char::isDigit) }) return h
        val shared = parts.takeLast(2).joinToString(".") in SHARED || (parts.last().length == 2 && parts[parts.size - 2] in SECOND)
        return parts.takeLast(if (shared) 3 else 2).joinToString(".")
    }
}
