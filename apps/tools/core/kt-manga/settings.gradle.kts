// The manga engine: a build of its own (Kotlin 2.5, which the app's Android build cannot take), JDK 21, Gradle from the
// PATH — no wrapper, because its jar would be a binary in the repository.
pluginManagement { repositories { gradlePluginPortal(); mavenCentral() } }
dependencyResolutionManagement {
    @Suppress("UnstableApiUsage")
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    @Suppress("UnstableApiUsage")
    repositories {
        mavenCentral()
        google { content { includeGroupByRegex("com\\.android.*") } }
    }
}
rootProject.name = "kt-manga"
include(":android-shim", ":androidx-shim", ":source-api", ":engine-core", ":engine-desktop", ":testext")
