// From Mihon (github.com/mihonapp/mihon, commit e432937), Apache-2.0: see LICENSES/Apache-2.0-mihon.txt.
package eu.kanade.tachiyomi.source

/**
 * A factory for creating sources at runtime.
 */
interface SourceFactory {
    /**
     * Create a new copy of the sources
     * @return The created sources
     */
    fun createSources(): List<Source>
}
