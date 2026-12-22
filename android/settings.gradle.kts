// Google's mirror of Maven Central is listed first: Maven Central itself sometimes answers "429 Too Many Requests" to GitHub's build machines.
val centralMirror = "https://maven-central.storage-download.googleapis.com/maven2/"
pluginManagement { repositories { google(); maven(url = "https://maven-central.storage-download.googleapis.com/maven2/"); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositories { google(); maven(url = centralMirror); mavenCentral() } }
rootProject.name = "ugvpn"
include(":app")
