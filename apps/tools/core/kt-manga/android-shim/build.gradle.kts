// Stand-ins for the android.* classes the engine and the extensions touch, for the computer only: a phone has the real ones.
plugins { `java-library` }

dependencies { implementation(libs.okhttp) }
