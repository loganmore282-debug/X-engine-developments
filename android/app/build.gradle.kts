plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Where the app signs in. Change with:  gradle assembleDebug -PapiBase=https://vpn.yourdomain.com
val apiBase: String = (project.findProperty("apiBase") as String?) ?: "http://161.97.98.107:8114"
// A release key is used only when the build machine provides one (see .github/workflows/build-vpn-android.yml); otherwise the debug key signs the app.
val releaseKeystore = rootProject.file("release.keystore")

android {
    namespace = "com.ugvpn.app"
    compileSdk = 34
    defaultConfig {
        applicationId = "com.ugvpn.app"
        minSdk = 26
        targetSdk = 34
        versionCode = (project.findProperty("buildNumber") as String?)?.toIntOrNull() ?: 1
        versionName = "1.0"
        buildConfigField("String", "API_BASE", "\"" + apiBase.trimEnd('/') + "\"")
    }
    buildFeatures { buildConfig = true }
    signingConfigs {
        if (releaseKeystore.exists()) {
            create("release") {
                storeFile = releaseKeystore
                storePassword = System.getenv("KS_PASS")
                keyAlias = System.getenv("KS_ALIAS")
                keyPassword = System.getenv("KS_PASS")
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            if (releaseKeystore.exists()) signingConfig = signingConfigs.getByName("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    packaging { jniLibs { useLegacyPackaging = true } }
}

dependencies {
    implementation("com.wireguard.android:tunnel:1.0.20230706")
}
