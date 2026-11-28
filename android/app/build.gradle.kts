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
        versionCode = 2
        versionName = "1.1"
    }

    // Fester Test-Schlüssel im Repo, damit jede neu gebaute APK (egal auf welchem Rechner)
    // als Update über die installierte App passt und die gespeicherten Einträge erhalten bleiben.
    // Standard-Debug-Schlüssel mit öffentlich bekanntem Passwort – nur für die private Nutzung.
    signingConfigs {
        getByName("debug") {
            storeFile = rootProject.file("keystore/kalorien-debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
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
