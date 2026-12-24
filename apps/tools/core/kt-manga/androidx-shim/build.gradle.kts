// Stand-ins for androidx.preference, used on both platforms: a source describes its settings with them, and the engine
// hands that description to the page. Nothing here draws.
plugins { `java-library` }

dependencies { compileOnly(project(":android-shim")) }
