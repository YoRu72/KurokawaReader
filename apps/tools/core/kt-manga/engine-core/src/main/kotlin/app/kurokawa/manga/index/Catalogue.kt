package app.kurokawa.manga.index

/** One extension per package out of every repository, and one owner per source. */
class Catalogue(lists: Collection<List<ExtensionEntry>>) {
    /** In the order of the repositories. */
    val extensions: List<ExtensionEntry>
    private val bySource: Map<Long, ExtensionEntry>

    init {
        val best = LinkedHashMap<String, ExtensionEntry>()
        for (e in lists.flatten()) { val had = best[e.pkg]; if (had == null || better(e, had)) best[e.pkg] = e }
        val owner = HashMap<Long, ExtensionEntry>()
        // A source may move to another package while the old one is still listed: the first repository keeps it.
        extensions = best.values.mapNotNull { e ->
            val own = e.sources.filter { s -> s.id !in owner }.distinctBy { it.id }
            val kept = if (own.size == e.sources.size) e else e.copy(sources = own)
            own.forEach { owner[it.id] = kept }
            kept.takeIf { own.isNotEmpty() }
        }
        bySource = owner
    }

    fun of(source: Long): ExtensionEntry? = bySource[source]

    companion object {
        /** The current generation before the older one, then the first repository, then the higher version. */
        internal fun better(a: ExtensionEntry, b: ExtensionEntry): Boolean = when {
            Libs.runs(a.lib) != Libs.runs(b.lib) -> Libs.runs(a.lib)
            Libs.old(a.lib) != Libs.old(b.lib) -> !Libs.old(a.lib)
            a.repo.first != b.repo.first -> a.repo.first
            else -> a.code > b.code
        }
    }
}
