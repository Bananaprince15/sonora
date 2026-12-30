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

# Preserve NewPipeExtractor and its JS / parsing runtime (Rhino, nanojson, protobuf, jsoup)
-keep class org.schabi.newpipe.** { *; }
-dontwarn org.schabi.newpipe.**
-keep class org.mozilla.javascript.** { *; }
-dontwarn org.mozilla.javascript.**
-dontwarn org.mozilla.javascript.tools.**
-keep class org.mozilla.classfile.ClassFileWriter
-keep class org.mozilla.classfile.** { *; }
-dontwarn org.mozilla.classfile.**
-keep class com.grack.nanojson.** { *; }
-keep class org.jsoup.** { *; }
-dontwarn org.jsoup.**
-keep class com.google.protobuf.** { *; }
-dontwarn com.google.protobuf.**
-dontwarn javax.script.**
-dontwarn javax.annotation.**