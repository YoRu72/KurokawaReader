// From Mihon (github.com/mihonapp/mihon, commit e432937), Apache-2.0: see LICENSES/Apache-2.0-mihon.txt.
package eu.kanade.tachiyomi.network

interface ProgressListener {
    fun update(bytesRead: Long, contentLength: Long, done: Boolean)
}
