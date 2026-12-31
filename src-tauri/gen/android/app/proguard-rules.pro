# SONORA Android ProGuard / R8 Rules
-keepattributes JavascriptInterface,AnnotationDefault,RuntimeVisibleAnnotations,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable
-keepattributes *Annotation*

# Preserve Tauri Rust JNI, Plugin & app classes
-keep class app.tauri.** { *; }
-keep class app.sonora.desktop.** { *; }

# Preserve @JavascriptInterface methods exposed on SonoraAndroidBridge and any WebView bridge
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Preserve Media3 Service & Session entry points
-keep class androidx.media3.** { *; }
-dontwarn androidx.media3.**

# Preserve Room database, entities, DAOs, and generated implementations
-keep class * extends androidx.room.RoomDatabase
-keep @androidx.room.Database class * { *; }
-keep @androidx.room.Entity class * { *; }
-keep @androidx.room.Dao interface * { *; }
-keep class app.sonora.desktop.db.** { *; }
-dontwarn androidx.room.**

# Networking & JSON serialization models
-keep class org.json.** { *; }
-keep class com.google.gson.** { *; }
-dontwarn com.google.gson.**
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

# Coil & WorkManager (Phase 1 Native Compose)
-dontwarn coil.**
-dontwarn androidx.work.**