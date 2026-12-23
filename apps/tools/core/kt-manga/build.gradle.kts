import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.dsl.KotlinJvmProjectExtension

plugins {
    alias(libs.plugins.kotlin) apply false
    alias(libs.plugins.serialization) apply false
}

// The same classes run on Android 8 (as a dex pack) and on the computer's Java: only what both have may be used, so
// everything is compiled against Java 8's own library.
subprojects {
    tasks.withType<JavaCompile>().configureEach { options.release = 8; options.encoding = "UTF-8"; options.compilerArgs.add("-Xlint:-options") }
    plugins.withId("org.jetbrains.kotlin.jvm") {
        extensions.configure<KotlinJvmProjectExtension> {
            compilerOptions { jvmTarget = JvmTarget.JVM_1_8; freeCompilerArgs.addAll("-Xjdk-release=1.8", "-Xcontext-parameters") }
        }
    }
}
