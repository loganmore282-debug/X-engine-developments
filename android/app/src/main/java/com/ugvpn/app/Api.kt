package com.ugvpn.app

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** What the server said: a status code and a JSON body (or an error message). Network calls must run off the main thread. */
class ApiResult(val code: Int, val json: JSONObject) {
    val ok get() = code in 200..299
    val error: String get() = json.optString("error", if (code == 0) "No internet connection." else "Something went wrong ($code).")
}

object Api {
    fun call(method: String, path: String, body: JSONObject? = null, token: String? = null): ApiResult {
        var c: HttpURLConnection? = null
        return try {
            c = URL(BuildConfig.API_BASE + path).openConnection() as HttpURLConnection
            c.requestMethod = method
            c.connectTimeout = 15000
            c.readTimeout = 20000
            c.setRequestProperty("Accept", "application/json")
            if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val code = c.responseCode
            val stream = if (code in 200..299) c.inputStream else c.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            ApiResult(code, try { JSONObject(text) } catch (e: Exception) { JSONObject() })
        } catch (e: Exception) {
            ApiResult(0, JSONObject())
        } finally {
            c?.disconnect()
        }
    }
}
