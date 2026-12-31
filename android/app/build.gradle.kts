import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
    id("com.google.devtools.ksp")
}

val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties().apply {
    if (keystorePropertiesFile.exists()) {
        keystorePropertiesFile.inputStream().use { load(it) }
    }
}

android {
    namespace = "com.zylod.wholesale"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.zylod.wholesale"
        minSdk = 24
        targetSdk = 35
        versionCode = 295
        // CI passes -PcommitSuffix=<short-sha> so every CI-built APK is
        // traceable to its exact commit on-device (Settings → Apps).
        // Local builds stay plain "2.4.48".
        versionName = "2.4.55" + (findProperty("commitSuffix")?.let { "-$it" } ?: "")

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables {
            useSupportLibrary = true
        }

        manifestPlaceholders["appAuthRedirectScheme"] = "zylod"
    }

    signingConfigs {
        // Real release signing comes from android/keystore.properties (not
        // checked in): storeFile, storePassword, keyAlias, keyPassword.
        if (keystorePropertiesFile.exists()) {
            create("release") {
                storeFile = rootProject.file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            // HTTPS-only, production endpoint list. t227: the deployed live
            // backend comes FIRST — zylod.com is a placeholder that answers
            // nothing today, and a release whose only candidate is dead shows
            // "Can't reach Zylod" on every screen (owner device report).
            // Probes are ordered: first GENUINE Zylod server wins
            // (ServerConfig.resolve).
            buildConfigField(
                "String[]",
                "SERVER_ENDPOINTS",
                "new String[]{\"https://preview-chat-a71d16fe-4230-4770-8de5-4a51e638e6e8.space-z.ai\", \"https://zylod.com\"}"
            )
            manifestPlaceholders["usesCleartextTraffic"] = "false"
            signingConfig = if (keystorePropertiesFile.exists()) {
                signingConfigs.getByName("release")
            } else {
                // No keystore.properties yet — debug-key signing for local
                // side-loading only. Create it before any Play upload.
                signingConfigs.getByName("debug")
            }
        }
        debug {
            applicationIdSuffix = ".debug"
            isDebuggable = true
            // Dev discovery list. t241: the emulator loopback (CI-local dev
            // server at 10.0.2.2:3000, serving THIS commit's web bundle)
            // comes FIRST — ServerConfig.resolve now prefers the endpoint
            // whose served bundle matches this APK's build sha (PASS 1),
            // with first-genuine-in-order (PASS 2) as the fallback, so a
            // stale deployed preview can no longer outrank the local CI
            // server on the emulator. On real devices 10.0.2.2 is the
            // device's own loopback (probe-dead, skipped), so the rest of
            // the order — Wi-Fi dev hosts, localhost, ngrok tunnels, then
            // the live deployed backend — decides as before. Personal/dev
            // URLs must never leak into release builds.
            buildConfigField(
                "String[]",
                "SERVER_ENDPOINTS",
                if (findProperty("statementQaLoopback") == "true") "new String[]{\"http://127.0.0.1:3000\"}" else
                if (findProperty("designQaLoopbackOnly") == "true") "new String[]{\"http://10.0.2.2:3000\"}" else
                "new String[]{\"http://10.0.2.2:3000\", \"https://preview-chat-a71d16fe-4230-4770-8de5-4a51e638e6e8.space-z.ai\", \"http://192.168.2.100:3000\", \"http://192.168.2.101:3000\", \"http://192.168.43.79:3000\", \"http://localhost:3000\", \"https://jugular-winnings-backfield.ngrok-free.dev\", \"https://zylodbd.ngrok.dev\", \"https://zylod.com\"}"
            )
            manifestPlaceholders["usesCleartextTraffic"] = "true"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        viewBinding = true
        buildConfig = true
        compose = true
    }

    // t217: Kotlin 2.0.20 — the Compose compiler now ships as the
    // org.jetbrains.kotlin.plugin.compose plugin; the legacy
    // composeOptions.kotlinCompilerExtensionVersion block is obsolete
    // (removed). Strong skipping is ON by default from 2.0.20 — unstable
    // params/comparison-lambda classes no longer force whole-screen
    // recomposition (the remaining recomposition-lag lever from t216).
}

dependencies {
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("com.google.android.material:material:1.11.0")
    implementation("androidx.constraintlayout:constraintlayout:2.1.4")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.7.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-ktx:2.7.0")

    // Room Database for Offline Cache
    val roomVersion = "2.6.1"
    implementation("androidx.room:room-runtime:$roomVersion")
    implementation("androidx.room:room-ktx:$roomVersion")
    ksp("androidx.room:room-compiler:$roomVersion")

    // Background drain of the offline sync queue
    implementation("androidx.work:work-runtime-ktx:2.9.0")

    // Encrypted storage for the mirrored session token
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    // Coroutines
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.0")

    // Network & JSON
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.code.gson:gson:2.10.1")

    // Compose UI shell (native Tier 1 screens) — see ARCHITECTURE.md
    implementation(platform("androidx.compose:compose-bom:2024.09.03"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.9.2")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.7.0")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.7.0")
    implementation("androidx.navigation:navigation-compose:2.7.7")
    debugImplementation("androidx.compose.ui:ui-tooling")

    // Images
    implementation("io.coil-kt:coil-compose:2.6.0")

    // API layer (Retrofit + kotlinx.serialization)
    implementation("com.squareup.retrofit2:retrofit:2.11.0")
    implementation("com.squareup.retrofit2:converter-kotlinx-serialization:2.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")

    // WebView document-start JS injection — Phase 1 auth handoff seeds
    // b2b-auth-storage before the SPA boots (spec §3.0 / §6.3). Frozen-stack
    // addition authorised by the Phase 1 brief.
    implementation("androidx.webkit:webkit:1.11.0")

    // QR generation for the PDP share dialog (port of web qrcode.react).
    // Generator-only artifact; no scanner (ML Kit already covers scanning).
    implementation("com.google.zxing:core:3.5.3")

    // Barcode scanner
    implementation("com.google.mlkit:barcode-scanning:17.2.0")
    implementation("androidx.camera:camera-camera2:1.3.2")
    implementation("androidx.camera:camera-lifecycle:1.3.2")
    implementation("androidx.camera:camera-view:1.3.2")

    // Testing
    testImplementation("junit:junit:4.13.2")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation(platform("androidx.compose:compose-bom:2024.09.03"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("androidx.test.ext:junit:1.1.5")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.1")
}

// t282: Room schema export directory — @Database(exportSchema = true) writes
// app/schemas/…AppDatabase/<version>.json at build time so entity changes are
// diffable and migration-testable (checked in, per Room's guidance).
ksp {
    arg("room.schemaLocation", "$projectDir/schemas")
}
