package app.kurokawa.manga.desk

import app.kurokawa.manga.verify.Why
import java.io.File
import java.lang.invoke.MethodType
import java.util.concurrent.ConcurrentHashMap
import java.util.zip.ZipFile

/**
 * Finds what an extension wants from a phone that this program does not have, before any of it is run: without this a
 * source would open and then fail in the middle of something. Only code that can be reached from the extension's own
 * sources counts: nearly every extension also brings a small screen for links opened on a phone, which nobody makes here.
 */
class LinkCheck(private val host: ClassLoader) {
    private class Known(val type: Class<*>, val members: Set<String>)

    private val known = ConcurrentHashMap<String, Any>()

    /** Null when everything the extension needs is here. */
    fun reasonAgainst(file: File): Why? {
        val out = missing(file, manifest(file).classes).filter { m -> OPTIONAL.none { m.startsWith(it) } }
        return when {
            out.isEmpty() -> null
            // A source that reads its site through a hidden browser: there is none in this program.
            out.any { it.startsWith("android/webkit/Web") } -> Why.NEEDS_BROWSER
            else -> Why.MISSING
        }
    }

    /** Classes («a/B») and members («a/B.name:descriptor») that [roots] in [file] lead to and that are nowhere. */
    fun missing(file: File, roots: Collection<String>): Set<String> {
        val own = ZipFile(file).use { zip ->
            zip.entries().asSequence().filter { it.name.endsWith(".class") && !it.name.startsWith("META-INF/") }
                .map { e -> ClassFile(zip.getInputStream(e).use { it.readBytes() }) }.associateBy { it.name }
        }
        val out = sortedSetOf<String>()
        val seen = HashSet<String>()
        val next = ArrayDeque(roots.map { it.replace('.', '/') })
        while (next.isNotEmpty()) {
            val name = next.removeLast()
            if (!seen.add(name)) continue
            val c = own[name]
            if (c == null) { if (type(name) == null) out += name; continue }
            next += c.classes
            c.parent?.let { next += it }
            for (m in c.uses) {
                val owner = ClassFile.plain(m.owner)?.takeIf { it == m.owner } ?: continue
                if (has(own, owner, "${m.name}:${m.desc}") == false) out += "$owner.${m.name}:${m.desc}"
            }
        }
        return out
    }

    /** Null when the class itself is missing, or something above it: that is said once, for the class. */
    private fun has(own: Map<String, ClassFile>, owner: String, member: String): Boolean? {
        // Its real descriptor is made up at every call.
        if (owner == "java/lang/invoke/MethodHandle" || owner == "java/lang/invoke/VarHandle") return true
        val c = own[owner]
        if (c == null) {
            val t = type(owner) ?: return null
            if (member in t.members) return true
            if (member.startsWith("<init>")) return false
            val above = listOfNotNull(t.type.superclass) + t.type.interfaces + if (t.type.isInterface) listOf(Any::class.java) else emptyList()
            return above.any { has(own, it.name.replace('.', '/'), member) == true }
        }
        if (member in c.members) return true
        if (member.startsWith("<init>")) return false
        var unsure = false
        for (up in listOfNotNull(c.parent) + c.interfaces) when (has(own, up, member)) { true -> return true; null -> unsure = true; false -> Unit }
        return if (unsure) null else false
    }

    private fun type(name: String): Known? = known.getOrPut(name) {
        try {
            val c = Class.forName(name.replace('/', '.'), false, host)
            Known(c, try { members(c) } catch (_: LinkageError) { emptySet() })
        } catch (_: ClassNotFoundException) { NONE } catch (_: LinkageError) { NONE }
    } as? Known

    private fun members(c: Class<*>): Set<String> = HashSet<String>().also { all ->
        c.declaredFields.forEach { all += "${it.name}:${it.type.descriptorString()}" }
        c.declaredMethods.forEach { all += "${it.name}:${MethodType.methodType(it.returnType, it.parameterTypes).descriptorString()}" }
        c.declaredConstructors.forEach { all += "<init>:${MethodType.methodType(Void.TYPE, it.parameterTypes).descriptorString()}" }
    }

    private companion object {
        val NONE = Any()
        /** Tried by extensions when they are there (a quicker picture decoder of the phone apps, a mail library's extra): each falls back by itself. */
        val OPTIONAL = listOf("ca/mpreg/imagedecoder/", "tachiyomi/decoder/", "javax/el/")
    }
}
