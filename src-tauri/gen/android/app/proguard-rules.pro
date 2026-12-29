# SONORA Android ProGuard / R8 Rules
-keepattributes JavascriptInterface
-keepattributes *Annotation*
-keepattributes SourceFile,LineNumberTable

# Preserve Tauri Rust JNI & Plugin classes
-keep class app.tauri.** { *; }
-keep class app.sonora.desktop.** { *; }

# Preserve @JavascriptInterface methods exposed on SonoraAndroidBridge
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Preserve Media3 Service & Session entry points
-keep class androidx.media3.** { *; }
-dontwarn androidx.media3.**

# Preserve Room database, entities, DAOs, and generated implementations
-keep class * extends androidx.room.RoomDatabase
-keep @androidx.room.Entity class * { *; }
-keep class app.sonora.desktop.db.** { *; }
-dontwarn androidx.room.**
-dontwarn okhttp3.**
-dontwarn okio.**