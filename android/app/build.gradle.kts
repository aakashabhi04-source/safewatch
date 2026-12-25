plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Parent app sync (Supabase). Set as Gradle properties (-P or ~/.gradle/gradle.properties) or
// environment variables. Left empty, the app works with SMS alerts only.
fun syncSetting(name: String): String =
    (project.findProperty(name)?.toString() ?: System.getenv(name) ?: "").trim().replace("\"", "")

android {
    namespace = "app.safewatch.child"
    compileSdk = 34

    defaultConfig {
        applicationId = "app.safewatch.child"
        minSdk = 26
        targetSdk = 34
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0.${System.getenv("GITHUB_RUN_NUMBER") ?: "0"}"

        buildConfigField("String", "SUPABASE_URL", "\"${syncSetting("SAFEWATCH_SUPABASE_URL").trimEnd('/')}\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"${syncSetting("SAFEWATCH_SUPABASE_ANON_KEY")}\"")
    }

    signingConfigs {
        // The signing key comes from CI (see .github/workflows/android.yml) and is never committed.
        create("release") {
            storeFile = file(System.getenv("SIGNING_STORE_FILE") ?: "release.jks")
            storePassword = System.getenv("SIGNING_STORE_PASSWORD")
            keyAlias = System.getenv("SIGNING_KEY_ALIAS") ?: "safewatch"
            keyPassword = System.getenv("SIGNING_STORE_PASSWORD")
        }
    }

    buildTypes {
        debug {
            // Test build: installs next to the real app and can fake chat notifications (see MessageExtractor).
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            // With a stable key from CI, test builds also install as updates.
            if (System.getenv("SIGNING_STORE_FILE") != null) signingConfig = signingConfigs.getByName("release")
        }
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { viewBinding = true; buildConfig = true }
    androidResources { noCompress += "bin" }
}

dependencies {
    implementation(project(":engine"))
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    testImplementation("junit:junit:4.13.2")
}
