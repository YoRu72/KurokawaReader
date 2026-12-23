// The engine for a phone, as one file of dex code. A build of its own: it needs Android's own classes (ANDROID_HOME, platform
// 35), which the engine and its tests on a computer do without.
pluginManagement { repositories { gradlePluginPortal(); mavenCentral() } }
dependencyResolutionManagement {
    @Suppress("UnstableApiUsage")
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    @Suppress("UnstableApiUsage")
    repositories {
        mavenCentral()
        google { content { includeGroupByRegex("com\\.android.*"); includeGroupByRegex("androidx.*") } }
    }
    versionCatalogs { create("libs") { from(files("../gradle/libs.versions.toml")) } }
}
rootProject.name = "engine-android"
includeBuild("..") {
    dependencySubstitution {
        listOf("android-shim", "engine-core", "source-api").forEach { substitute(module("kt-manga:$it")).using(project(":$it")) }
    }
}
