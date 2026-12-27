-keep class com.sun.jna.** { *; }
-keep class uniffi.** { *; }
-keep class tech.vesten.app.VestenApp { *; }
-keep class tech.vesten.app.data.** { *; }
-keep class com.google.firebase.messaging.** { *; }
-keep class tech.vesten.app.ui.theme.VestenThemeSpec { *; }
-keep class tech.vesten.app.ui.theme.VestenThemeSpec$Companion { *; }
-keep class androidx.camera.** { *; }
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.SerializationKt
-keepclassmembers class tech.vesten.app.data.** {
    *** Companion;
}
-keepclasseswithmembers class tech.vesten.app.data.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keepclasseswithmembers class tech.vesten.app.ui.theme.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keepclassmembers class androidx.camera.camera2.Camera2Config$DefaultProvider {
    public <init>();
}
-dontwarn java.awt.**
-dontwarn com.google.errorprone.annotations.**
-dontwarn com.google.auto.value.**
