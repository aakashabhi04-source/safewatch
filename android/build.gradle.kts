// Kotlin's Gradle plugin is declared here once; the Android plugin is declared in app/ so the
// engine module can build and test without the Android SDK.
plugins {
    id("org.jetbrains.kotlin.jvm") version "1.9.24" apply false
}
