plugins {
    alias(libs.plugins.kotlin)
    alias(libs.plugins.serialization)
    `java-library`
}

/** Our own extension's classes, as a file to pack and sign: never on the tests' own class path. */
val testExtension: Configuration by configurations.creating { isCanBeConsumed = false; isTransitive = false }

dependencies {
    testExtension(project(":testext"))
    compileOnly(project(":android-shim"))
    api(project(":source-api"))
    implementation(libs.apksig)

    testImplementation(project(":android-shim"))
    testImplementation(libs.quickjs.jvm) { isTransitive = false }
    testImplementation(libs.junit)
    testImplementation(libs.mockwebserver)
    testImplementation(libs.apksig)
    testRuntimeOnly(libs.junit.launcher)
}

tasks.test {
    useJUnitPlatform()
    // (Windows deletes no file that is still open: the engine's cache and its notes stay open as long as the program runs.)
    if (org.gradle.internal.os.OperatingSystem.current().isWindows) systemProperty("junit.jupiter.tempdir.cleanup.mode.default", "NEVER")
    val classes: FileCollection = testExtension
    inputs.files(classes)
    doFirst { systemProperty("kt.testext", classes.singleFile.absolutePath) }
    // The published indexes and extensions, when somebody has copies at hand (never committed, never fetched here).
    listOf("KT_MANGA_INDEXES", "KT_MANGA_SAMPLES").forEach { name -> System.getenv(name)?.let { environment(name, it) } }
    maxHeapSize = "768m"
    testLogging { events("failed", "skipped"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}

// The tests sign their own extensions with the tools of the Java they run on.
tasks.compileTestKotlin {
    compilerOptions { jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_21; freeCompilerArgs = listOf("-Xjdk-release=21") }
}
tasks.compileTestJava { options.release = 21 }
