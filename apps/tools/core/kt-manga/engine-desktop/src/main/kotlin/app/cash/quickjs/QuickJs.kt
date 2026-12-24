package app.cash.quickjs

import com.dokar.quickjs.evaluate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import java.io.Closeable

class QuickJsException @JvmOverloads constructor(message: String?, @Suppress("UNUSED_PARAMETER") stack: String? = null) : RuntimeException(message)

/**
 * The JavaScript engine under the name extensions know it by. The library of that name has no Windows build, so this is
 * its face over one that has. Objects handed to a script are not here: no extension uses them, and one that did would be
 * marked before it runs.
 */
class QuickJs private constructor(private val js: com.dokar.quickjs.QuickJs) : Closeable {

    fun evaluate(script: String): Any? = evaluate(script, "?")

    fun evaluate(script: String, fileName: String): Any? = plain(run { js.evaluate<Any?>(script, fileName, false) })

    fun compile(sourceCode: String, fileName: String): ByteArray = run { js.compile(sourceCode, fileName, false) }

    fun execute(bytecode: ByteArray): Any? = plain(run { js.evaluate<Any?>(bytecode) })

    override fun close() = js.close()

    // On another thread than the one asking, so that a question given up on also stops a script that never ends.
    private fun <T> run(block: suspend CoroutineScope.() -> T): T = try {
        runBlocking(Dispatchers.IO, block)
    } catch (e: com.dokar.quickjs.QuickJsException) {
        throw QuickJsException(e.message)
    }

    companion object {
        private const val MOST_MEMORY = 128L * 1024 * 1024
        private const val MOST_MS = 30_000L

        @JvmStatic fun create(): QuickJs = try {
            QuickJs(com.dokar.quickjs.QuickJs.create(Dispatchers.IO).apply { memoryLimit = MOST_MEMORY; evaluationTimeoutMillis = MOST_MS })
        } catch (e: com.dokar.quickjs.QuickJsException) {
            throw QuickJsException(e.message)
        }

        /** As the original answers: a number as Integer or Double, a list as an array,, and null for what is no value. */
        private fun plain(v: Any?): Any? = when (v) {
            is String, is Boolean, is Int, is Double -> v
            is Long -> if (v in Int.MIN_VALUE..Int.MAX_VALUE) v.toInt() else v.toDouble()
            is List<*> -> v.map(::plain).toTypedArray()
            else -> null
        }
    }
}
