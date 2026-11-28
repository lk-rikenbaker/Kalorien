plugins {
    id("com.android.application")
}

android {
    namespace = "de.kalorien.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "de.kalorien.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Zum Testen mit dem Debug-Schlüssel signiert, damit die Release-APK direkt installierbar ist.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
}

// Die Web-App (index.html, styles.css, js/, icons/) aus dem Hauptordner des Repos
// bei jedem Build in die App-Assets kopieren – so gibt es nur eine Quelle für den Code.
val copyWebApp by tasks.registering(Copy::class) {
    val webRoot = rootProject.projectDir.parentFile
    from(webRoot) {
        include("index.html", "styles.css", "js/**", "icons/**")
    }
    into(layout.projectDirectory.dir("src/main/assets/www"))
}
tasks.named("preBuild") { dependsOn(copyWebApp) }
