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
