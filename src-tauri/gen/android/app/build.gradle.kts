import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.devtools.ksp")
}

val localProperties = Properties().apply {
    val propFile = rootProject.file("local.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

val keystoreProperties = Properties().apply {
    val propFile = rootProject.file("keystore.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

fun escapeBuildConfigString(raw: String): String =
    "\"" + raw.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

val supabaseUrl: String = (System.getenv("SUPABASE_URL")?.takeIf { it.isNotBlank() }
    ?: localProperties.getProperty("SUPABASE_URL")?.trim()
    ?: "").trim()
val supabaseAnonKey: String = (System.getenv("SUPABASE_ANON_KEY")?.takeIf { it.isNotBlank() }
    ?: localProperties.getProperty("SUPABASE_ANON_KEY")?.trim()
    ?: "").trim()

val keystorePath: String? = System.getenv("SONORA_KEYSTORE_PATH")?.takeIf { it.isNotBlank() }
    ?: keystoreProperties.getProperty("storeFile")?.trim()?.takeIf { it.isNotEmpty() }
val keystorePassword: String? = System.getenv("SONORA_KEYSTORE_PASSWORD")?.takeIf { it.isNotEmpty() }
    ?: keystoreProperties.getProperty("storePassword")?.takeIf { it.isNotEmpty() }
val keyAliasEnv: String? = System.getenv("SONORA_KEY_ALIAS")?.takeIf { it.isNotEmpty() }
    ?: keystoreProperties.getProperty("keyAlias")?.trim()?.takeIf { it.isNotEmpty() }
val keyPasswordEnv: String? = System.getenv("SONORA_KEY_PASSWORD")?.takeIf { it.isNotEmpty() }
    ?: keystoreProperties.getProperty("keyPassword")?.takeIf { it.isNotEmpty() }

android {
    compileSdk = 36
    namespace = "app.sonora.desktop"

    defaultConfig {
        // Allow HTTP Icecast/Shoutcast internet radio & local LAN OpenSubsonic streams alongside HTTPS
        manifestPlaceholders["usesCleartextTraffic"] = "true"
        applicationId = "app.sonora.desktop"
        minSdk = 30
        targetSdk = 35
        versionCode = 1000
        versionName = "1.0.0"

        buildConfigField("String", "SUPABASE_URL", escapeBuildConfigString(supabaseUrl))
        buildConfigField("String", "SUPABASE_ANON_KEY", escapeBuildConfigString(supabaseAnonKey))
    }

    signingConfigs {
        if (keystorePath != null && !keystorePassword.isNullOrEmpty() && !keyAliasEnv.isNullOrEmpty()) {
            create("release") {
                val rawStore = File(keystorePath)
                storeFile = if (rawStore.isAbsolute) rawStore else rootProject.file(keystorePath)
                storePassword = keystorePassword
                keyAlias = keyAliasEnv
                keyPassword = if (!keyPasswordEnv.isNullOrEmpty()) keyPasswordEnv else keystorePassword
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isMinifyEnabled = false
        }
        getByName("release") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            signingConfigs.findByName("release")?.let {
                signingConfig = it
            }
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = true
    }

    buildFeatures {
        buildConfig = true
        compose = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_17
    }
}

val media3Version = "1.11.2"

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs_nio:2.1.4")

    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    implementation("androidx.documentfile:documentfile:1.0.1")
    implementation("androidx.palette:palette-ktx:1.0.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")

    // 100% Native Jetpack Compose UI Stack
    val composeBom = platform("androidx.compose:compose-bom:2026.06.01")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.animation:animation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.10.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.10.0")
    implementation("androidx.navigation:navigation-compose:2.9.7")
    implementation("io.coil-kt:coil-compose:2.7.0")
    implementation("androidx.datastore:datastore-preferences:1.2.1")
    implementation("androidx.work:work-runtime-ktx:2.11.2")

    // On-device YouTube audio extraction (Java 17 + coreLibraryDesugaring)
    implementation("com.github.teamnewpipe:NewPipeExtractor:v0.27.2")

    // Room local persistence (offline lyrics cache, listening stats, playlists, offline downloads)
    implementation("androidx.room:room-runtime:2.8.5")
    implementation("androidx.room:room-ktx:2.8.5")
    ksp("androidx.room:room-compiler:2.8.5")

    // Native Android Background Audio, Foreground Service, Lock-Screen & Bluetooth MediaSession
    implementation("androidx.media3:media3-exoplayer:$media3Version")
    implementation("androidx.media3:media3-exoplayer-hls:$media3Version")
    implementation("androidx.media3:media3-datasource:$media3Version")
    implementation("androidx.media3:media3-database:$media3Version")
    implementation("androidx.media3:media3-session:$media3Version")
    implementation("androidx.media3:media3-ui:$media3Version")
    implementation("androidx.media3:media3-common:$media3Version")

    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}
