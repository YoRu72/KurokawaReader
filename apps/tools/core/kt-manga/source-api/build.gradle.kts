// What an extension links to: the source classes, the network helpers and the engine's own network client.
plugins {
    alias(libs.plugins.kotlin)
    alias(libs.plugins.serialization)
    `java-library`
}

dependencies {
    compileOnly(project(":android-shim"))
    compileOnly(libs.quickjs.jvm) { isTransitive = false }
    api(project(":androidx-shim"))
    api(libs.coroutines)
    api(libs.json)
    api(libs.json.okio)
    api(libs.protobuf)
    api(libs.okhttp)
    api(libs.okhttp.brotli)
    api(libs.okhttp.zstd)
    api(libs.okio)
    api(libs.jsoup)
    api(libs.rxjava)
    api(libs.injekt)
    api(libs.xml.core)
    api(libs.xml)
}
