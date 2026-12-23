import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.plugin.KotlinPlatformType
import java.time.LocalDateTime
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

plugins {
    alias(libs.plugins.kotlin)
    alias(libs.plugins.serialization)
}

val sdk = providers.environmentVariable("ANDROID_HOME").orElse(providers.environmentVariable("ANDROID_SDK_ROOT"))
val androidJar = files(sdk.map { "$it/platforms/android-35/android.jar" })
/** Android 8: what the engine is written for. */
val minApi = 26

val dexer: Configuration by configurations.creating { isCanBeConsumed = false }

/** What goes with the engine: the phone's own editions of the libraries that have one (OkHttp, Zstandard, xmlutil, QuickJS). */
val phone: Configuration by configurations.creating {
    isCanBeConsumed = false
    extendsFrom(configurations.implementation.get())
    attributes {
        attribute(Usage.USAGE_ATTRIBUTE, objects.named(Usage.JAVA_RUNTIME))
        attribute(Category.CATEGORY_ATTRIBUTE, objects.named(Category.LIBRARY))
        attribute(TargetJvmEnvironment.TARGET_JVM_ENVIRONMENT_ATTRIBUTE, objects.named(TargetJvmEnvironment.ANDROID))
        attribute(KotlinPlatformType.attribute, KotlinPlatformType.androidJvm)
    }
    // Only a start-up helper of apps: there is none in a file that is loaded later.
    exclude(group = "androidx.startup")
    exclude(group = "androidx.tracing")
}

dependencies {
    compileOnly(androidJar)
    implementation("kt-manga:engine-core")
    implementation("kt-manga:source-api")
    implementation(libs.quickjs.phone)
    // (Dispatchers.Main, which every extension with a web page of its own goes through. Found by its name, not linked to.)
    implementation(libs.coroutines.phone)
    dexer(libs.r8)
    // (The tests run on a computer, with the stand-ins a computer's engine has.)
    testImplementation("kt-manga:android-shim")
    testImplementation(libs.junit)
    testImplementation(libs.r8)
    testRuntimeOnly(libs.junit.launcher)
}

kotlin {
    // (The script library is Java 11's; what a phone runs is made from it below.)
    compilerOptions { jvmTarget = JvmTarget.JVM_11; freeCompilerArgs.addAll("-Xjdk-release=11") }
    // The face extensions know the script engine by is the computer's: both stand on the same library.
    sourceSets.main { kotlin.srcDir(layout.buildDirectory.dir("shared")) }
}
tasks.withType<JavaCompile>().configureEach { options.release = 11; options.encoding = "UTF-8"; options.compilerArgs.add("-Xlint:-options") }
val shared by tasks.registering(Sync::class) { from("../engine-desktop/src/main/kotlin") { include("app/cash/**") }; into(layout.buildDirectory.dir("shared")) }
tasks.compileKotlin { dependsOn(shared) }

tasks.test { useJUnitPlatform(); maxHeapSize = "512m"; testLogging { events("failed", "skipped"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL } }
tasks.compileTestKotlin { compilerOptions { jvmTarget = JvmTarget.JVM_21; freeCompilerArgs = listOf("-Xjdk-release=21") } }
tasks.compileTestJava { options.release = 21 }

/** The class files, the natives of the phones the app runs on, and everything else, each in a folder of its own. */
val parts by tasks.registering {
    val from: FileCollection = phone + files(tasks.jar)
    val to = layout.buildDirectory.dir("parts")
    inputs.files(from)
    outputs.dir(to)
    // Kept out of the engine's own class files: what it brings in its place is in src/main/java.
    val ours = setOf("okhttp3/internal/publicsuffix/PublicSuffixList_androidKt.class")
    doLast {
        val top = to.get().asFile.apply { deleteRecursively() }
        fun write(path: String, bytes: ByteArray) = File(top, path).apply { parentFile.mkdirs() }.writeBytes(bytes)
        fun jar(name: String, entries: Sequence<Pair<String, ByteArray>>, own: Boolean) {
            val out = File(top, "classes/$name").apply { parentFile.mkdirs() }
            ZipOutputStream(out.outputStream().buffered()).use { z ->
                for ((n, b) in entries) when {
                    n.endsWith("/") || n.startsWith("META-INF/versions/") || n == "module-info.class" || n == "META-INF/MANIFEST.MF" -> Unit
                    n.endsWith(".class") -> if (own || n !in ours) { z.putNextEntry(ZipEntry(n)); z.write(b); z.closeEntry() }
                    // Only for compilers, and the natives of computers.
                    n.endsWith(".kotlin_module") || n.endsWith(".knm") || n.endsWith(".so") || n.endsWith(".dll") || n.endsWith(".dylib") || n.startsWith("META-INF/maven/") || n.startsWith("META-INF/proguard/") || n.startsWith("META-INF/com.android.tools/") -> Unit
                    n.startsWith("META-INF/services/") -> File(top, "other/$n").apply { parentFile.mkdirs() }.appendBytes(b + '\n'.code.toByte())
                    else -> write("other/$n", b)
                }
            }
        }
        fun read(f: File) = ZipFile(f).use { z -> z.entries().asSequence().filter { !it.isDirectory }.sortedBy { it.name }.map { it.name to z.getInputStream(it).use { i -> i.readBytes() } }.toList() }
        from.files.sortedBy { it.name }.forEachIndexed { i, f ->
            val name = "%03d-%s.jar".format(i, f.nameWithoutExtension)
            if (f.extension != "aar") return@forEachIndexed jar(name, read(f).asSequence(), f == tasks.jar.get().archiveFile.get().asFile)
            for ((n, b) in read(f)) when {
                n == "classes.jar" || n.startsWith("libs/") && n.endsWith(".jar") -> {
                    val inner = temporaryDir.resolve("inner.jar").apply { writeBytes(b) }
                    jar("$name-${n.substringAfterLast('/')}", read(inner).asSequence(), false)
                }
                n.startsWith("jni/") && n.endsWith(".so") && n.split('/')[1] in setOf("arm64-v8a", "armeabi-v7a", "x86_64") -> write("lib/${n.removePrefix("jni/")}", b)
                // (OkHttp's list of domain endings is an asset for an app; here it is found beside the classes.)
                n == "assets/PublicSuffixDatabase.list" -> write("other/okhttp3/internal/publicsuffix/PublicSuffixDatabase.list", b)
            }
        }
    }
}

val dex by tasks.registering(JavaExec::class) {
    dependsOn(parts)
    val classes = layout.buildDirectory.dir("parts/classes")
    val to = layout.buildDirectory.dir("dex")
    inputs.dir(classes)
    outputs.dir(to)
    classpath = dexer
    mainClass = "com.android.tools.r8.D8"
    maxHeapSize = "1g"
    doFirst {
        val out = to.get().asFile.apply { deleteRecursively(); mkdirs() }
        check(androidJar.singleFile.isFile) { "ANDROID_HOME has no platforms/android-35/android.jar" }
        args("--release", "--min-api", "$minApi", "--lib", androidJar.singleFile.path, "--output", out.path)
        args(classes.get().asFile.listFiles().orEmpty().sorted().map { it.path })
    }
}

/** build/pack: engine.jar (dex code and what its libraries read beside it) and lib/<processor>/ for scripts/mangapack.py. */
val pack by tasks.registering {
    dependsOn(dex)
    val build = layout.buildDirectory
    inputs.dir(build.dir("dex"))
    inputs.dir(build.dir("parts"))
    outputs.dir(build.dir("pack"))
    doLast {
        val b = build.get().asFile
        val top = File(b, "pack").apply { deleteRecursively(); mkdirs() }
        ZipOutputStream(File(top, "engine.jar").outputStream().buffered()).use { z ->
            // (Stored and without a time: the pack is compressed as a whole, and the same engine is the same file.)
            fun put(name: String, bytes: ByteArray) {
                z.putNextEntry(ZipEntry(name).apply { method = ZipEntry.STORED; size = bytes.size.toLong(); compressedSize = size; crc = CRC32().apply { update(bytes) }.value; setTimeLocal(LocalDateTime.of(1980, 2, 1, 0, 0)) })
                z.write(bytes); z.closeEntry()
            }
            put("META-INF/MANIFEST.MF", "Manifest-Version: 1.0\r\n\r\n".toByteArray())
            File(b, "dex").listFiles().orEmpty().filter { it.extension == "dex" }.sortedBy { it.name }.forEach { put(it.name, it.readBytes()) }
            File(b, "parts/other").walk().filter { it.isFile }.sortedBy { it.path }.forEach { put(it.relativeTo(File(b, "parts/other")).invariantSeparatorsPath, it.readBytes()) }
        }
        File(b, "parts/lib").copyRecursively(File(top, "lib"))
    }
}
