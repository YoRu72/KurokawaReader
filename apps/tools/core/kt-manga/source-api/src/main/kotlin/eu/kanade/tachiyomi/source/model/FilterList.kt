// From Mihon (github.com/mihonapp/mihon, commit e432937), Apache-2.0: see LICENSES/Apache-2.0-mihon.txt. Changed: without the @Stable mark.
package eu.kanade.tachiyomi.source.model

data class FilterList(val list: List<Filter<*>>) : List<Filter<*>> by list {

    constructor(vararg fs: Filter<*>) : this(if (fs.isNotEmpty()) fs.asList() else emptyList())

    override fun equals(other: Any?): Boolean {
        return false
    }

    override fun hashCode(): Int {
        return list.hashCode()
    }
}
