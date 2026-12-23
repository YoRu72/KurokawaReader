package app.kurokawa.manga.index

/**
 * One extension per package out of every repository, the built-in ones first, and one owner per source. [pins]: where the
 * reader wants a package from. [fits]: whether this machine can use a file at all. [bad]: whether its file was not what
 * its repository vouches for.
 */
class Catalogue(lists: Collection<List<ExtensionEntry>>, private val pins: Map<String, String> = emptyMap(), bad: (ExtensionEntry) -> Boolean = { false }, private val fits: (ExtensionEntry) -> Boolean = { Libs.runs(it.lib) }) {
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
        // A source may stand in two packages: it moved to another one, or a repository of the reader's own has it under a
        // package of its own. Whose it is does not change the order of the list.
        val whose = HashMap<Long, String>()
        for (e in best.sortedBy(::claim)) for (s in e.sources) whose.putIfAbsent(s.id, e.pkg)
        val owner = HashMap<Long, ExtensionEntry>()
        extensions = best.sortedBy { if (it.late) 2 else if (it.left) 1 else 0 }.mapNotNull { e ->
            val own = e.sources.filter { s -> whose[s.id] == e.pkg }.distinctBy { it.id }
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
     * Who has a source of two packages, the smallest first: the one the reader chose the repository of; what they added
     * themselves, knowing what it is used instead of, when it can be used here; the first repository. One that is in no list
     * any more leaves it to one that is, and what came later into a list of the reader's own takes nobody's.
     */
    internal fun claim(e: ExtensionEntry): Int = when {
        e.late -> 4
        e.left -> 3
        pins[e.pkg] == e.repo.id -> 0
        !e.repo.builtIn && fits(e) -> 1
        else -> 2
    }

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
