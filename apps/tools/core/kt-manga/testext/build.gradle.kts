// An extension of our own for the tests: the same shape as a published one, read from the made-up site the tests serve.
plugins {
    alias(libs.plugins.kotlin)
    alias(libs.plugins.serialization)
}

dependencies {
    compileOnly(project(":android-shim"))
    compileOnly(project(":source-api"))
}

// Half of it is the older way of writing one, which the source classes rightly call outdated.
kotlin { compilerOptions { suppressWarnings = true } }

// For the drive on a phone: these and a few more, as one JAR that tests/drive/mangaext.py makes APKs of.
val drive: SourceSet by sourceSets.creating { compileClasspath += sourceSets.main.get().output + sourceSets.main.get().compileClasspath }
val driveJar by tasks.registering(Jar::class) { archiveClassifier = "drive"; from(sourceSets.main.get().output, drive.output); exclude("android/**") }
