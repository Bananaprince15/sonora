# SONORA Android ProGuard / R8 Rules (100% Native Jetpack Compose)
-keepattributes AnnotationDefault,RuntimeVisibleAnnotations,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable
-keepattributes *Annotation*

# Preserve SONORA application classes, ViewModels, Workers, Services & Widgets
-keep class app.sonora.desktop.** { *; }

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

# Networking & JSON / kotlinx.serialization models
-keep class org.json.** { *; }
-keep class com.google.gson.** { *; }
-dontwarn com.google.gson.**
-dontwarn okhttp3.**
-dontwarn okio.**
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-dontwarn kotlinx.serialization.**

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

# Coil & WorkManager
-dontwarn coil.**
-dontwarn androidx.work.**