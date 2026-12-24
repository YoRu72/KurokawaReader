import org.jetbrains.kotlin.gradle.dsl.JvmTarget

// The engine as a program for a computer: Java's own classes where a phone has Android's.
plugins {
    alias(libs.plugins.kotlin)
    alias(libs.plugins.serialization)
    application
}

dependencies {
    implementation(project(":engine-core"))
    implementation(project(":android-shim"))
    implementation(libs.quickjs.desk)
    implementation(libs.imageio.jpeg)
    implementation(libs.imageio.webp)

    testImplementation(libs.junit)
    testImplementation(project(":source-api"))
    testRuntimeOnly(libs.junit.launcher)
}

// It runs on the Java it is shipped with, and only there.
kotlin { compilerOptions { jvmTarget = JvmTarget.JVM_21; freeCompilerArgs = listOf("-Xjdk-release=21") } }
tasks.withType<JavaCompile>().configureEach { options.release = 21 }

application { mainClass = "app.kurokawa.manga.desk.MainKt" }

tasks.test {
    useJUnitPlatform()
    // (Windows deletes no file that is still open: the engine's cache and its notes stay open as long as the program runs.)
    if (org.gradle.internal.os.OperatingSystem.current().isWindows) systemProperty("junit.jupiter.tempdir.cleanup.mode.default", "NEVER")
    listOf("KT_MANGA_SAMPLES").forEach { name -> System.getenv(name)?.let { environment(name, it) } }
    maxHeapSize = "512m"
    testLogging { events("failed", "skipped"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}
