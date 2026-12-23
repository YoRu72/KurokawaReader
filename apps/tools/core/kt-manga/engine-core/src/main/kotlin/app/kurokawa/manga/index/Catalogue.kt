package app.kurokawa.manga.index

/**
 * One extension per package out of every repository, the built-in ones first, and one owner per source. [pins]: where the
 * reader wants a package from. [fits]: whether this machine can use a file at all. [bad]: whether its file was not what
 * its repository vouches for.
 */
class Catalogue(lists: Collection<List<ExtensionEntry>>, pins: Map<String, String> = emptyMap(), bad: (ExtensionEntry) -> Boolean = { false }, private val fits: (ExtensionEntry) -> Boolean = { Libs.runs(it.lib) }) {
    /** In the order of the repositories. */
    val extensions: List<ExtensionEntry>
    private val bySource: Map<Long, ExtensionEntry>
    private val byPackage = LinkedHashMap<String, MutableList<ExtensionEntry>>()

    init {
        for (e in lists.flatten()) byPackage.getOrPut(e.pkg) { ArrayList(1) } += e
        val best = byPackage.mapNotNull { (pkg, all) ->
            // What came later into a list of the reader's own replaces nothing by itself, not even one that cannot be used.
            val own = all.filter { !it.late }.ifEmpty { all }.filterNot(bad)
            all.firstOrNull { it.repo.id == pins[pkg] && fits(it) && !bad(it) } ?: own.reduceOrNull { had, e -> if (better(e, had)) e else had }
        }
        val owner = HashMap<Long, ExtensionEntry>()
        // A source may move to another package while the old one is still listed: the first repository keeps it. One that is in
        // no list any more leaves it to one that is, and what came later into a list of the reader's own takes nobody's.
        extensions = best.sortedBy { if (it.late) 2 else if (it.left) 1 else 0 }.mapNotNull { e ->
            val own = e.sources.filter { s -> s.id !in owner }.distinctBy { it.id }
            val kept = if (own.size == e.sources.size) e else e.copy(sources = own)
            own.forEach { owner[it.id] = kept }
            kept.takeIf { own.isNotEmpty() }
        }
        bySource = owner
    }

    fun of(source: Long): ExtensionEntry? = bySource[source]

    /** Every repository's copy of a package. */
    fun copies(pkg: String): List<ExtensionEntry> = byPackage[pkg].orEmpty()

    /**
     * What came later into a list of the reader's own is behind everything; then what this machine can use, what is listed
     * before what is only here, the current generation before the older one, the first repository, the newer file. Of two
     * that are the same the one that stands first stays: the built-in one.
     */
    internal fun better(a: ExtensionEntry, b: ExtensionEntry): Boolean = when {
        a.late != b.late -> !a.late
        fits(a) != fits(b) -> fits(a)
        a.left != b.left -> !a.left
        Libs.old(a.lib) != Libs.old(b.lib) -> !Libs.old(a.lib)
        // Of the reader's own repositories the newer file is meant, also over the first one here.
        a.repo.builtIn && b.repo.builtIn && a.repo.first != b.repo.first -> a.repo.first
        else -> a.code > b.code
    }
}
