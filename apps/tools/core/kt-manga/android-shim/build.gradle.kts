// Stand-ins for the android.* classes the engine and the extensions touch, for the computer only: a phone has the real ones.
// Which ones and how much of each follows what published extensions call; engine-desktop's LinkCheck finds what is missing.
plugins { `java-library` }

dependencies {
    implementation(libs.okhttp)
    implementation(libs.jsoup)
}
