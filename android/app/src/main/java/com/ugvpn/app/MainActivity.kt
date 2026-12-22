package com.ugvpn.app

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject

class MainActivity : Activity() {
    private val prefs by lazy { getSharedPreferences("ugvpn", Context.MODE_PRIVATE) }
    private val ASK_VPN = 7
    private var busy = false
    private var replaceNext = false

    private lateinit var root: LinearLayout
    private lateinit var heading: TextView
    private lateinit var notice: TextView
    private lateinit var message: TextView

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun bg(color: Int, radius: Int, stroke: Int = 0) = GradientDrawable().apply {
        setColor(color); cornerRadius = dp(radius).toFloat(); if (stroke != 0) setStroke(dp(1), stroke)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(24), dp(56), dp(24), dp(24))
            setBackgroundColor(Color.parseColor("#0B1220"))
        }
        setContentView(root)
        show()
    }

    override fun onResume() {
        super.onResume()
        if (prefs.getString("token", null) != null) refreshMe()
    }

    private fun text(s: String, size: Float, color: String, bold: Boolean = false) = TextView(this).apply {
        this.text = s; textSize = size; setTextColor(Color.parseColor(color)); gravity = Gravity.CENTER
        if (bold) typeface = Typeface.DEFAULT_BOLD
    }

    private fun field(hint: String, password: Boolean) = EditText(this).apply {
        this.hint = hint; setHintTextColor(Color.parseColor("#8DA0C3")); setTextColor(Color.parseColor("#E8EEFC"))
        inputType = if (password) InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD else InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        setSingleLine(); background = bg(Color.parseColor("#131C2E"), 12, Color.parseColor("#22304A")); setPadding(dp(16), dp(14), dp(16), dp(14))
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12) }
    }

    private fun button(label: String, filled: Boolean) = Button(this).apply {
        text = label; isAllCaps = false; textSize = 17f; typeface = Typeface.DEFAULT_BOLD; stateListAnimator = null
        setTextColor(Color.parseColor(if (filled) "#032B24" else "#E8EEFC"))
        background = bg(Color.parseColor(if (filled) "#22C3A6" else "#1B2740"), 14)
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(54)).apply { topMargin = dp(16) }
    }

    private fun show() {
        root.removeAllViews()
        heading = text(getString(R.string.app_name), 28f, "#E8EEFC", true)
        notice = text("", 14f, "#8DA0C3"); message = text("", 14f, "#FF5D5D")
        root.addView(heading)
        if (prefs.getString("token", null) == null) loginView() else mainView()
        root.addView(notice.apply { setPadding(0, dp(20), 0, 0) })
        root.addView(message.apply { setPadding(0, dp(12), 0, 0) })
        loadInfo()
    }

    private fun loginView() {
        val name = field("Your name", false); val pass = field("Password", true)
        val go = button("Sign in", true)
        root.addView(text("Sign in with the name and password you were given.", 15f, "#8DA0C3").apply { setPadding(0, dp(8), 0, dp(12)) })
        root.addView(name); root.addView(pass); root.addView(go)
        go.setOnClickListener {
            if (busy) return@setOnClickListener
            val n = name.text.toString().trim(); val p = pass.text.toString()
            if (n.isEmpty() || p.isEmpty()) { message.text = "Type your name and password."; return@setOnClickListener }
            busy = true; go.isEnabled = false; message.text = ""
            Thread {
                val r = Api.call("POST", "/api/app/login", JSONObject().put("username", n).put("password", p))
                runOnUiThread {
                    busy = false; go.isEnabled = true
                    if (r.ok) { prefs.edit().putString("token", r.json.getString("token")).putString("name", r.json.optString("name", n)).apply(); show() } else message.text = r.error
                }
            }.start()
        }
    }

    private lateinit var status: TextView
    private lateinit var connect: Button

    private fun mainView() {
        root.addView(text(prefs.getString("name", "") ?: "", 16f, "#8DA0C3").apply { setPadding(0, dp(4), 0, 0) })
        status = text("Checking your account…", 16f, "#E8EEFC").apply { setPadding(0, dp(40), 0, dp(24)) }
        root.addView(status)
        connect = button(if (Vpn.isUp(this)) "Disconnect" else "Connect", true).apply { layoutParams = LinearLayout.LayoutParams(dp(220), dp(220)).apply { gravity = Gravity.CENTER_HORIZONTAL }; textSize = 22f; background = bg(Color.parseColor(if (Vpn.isUp(this@MainActivity)) "#FF5D5D" else "#22C3A6"), 110) }
        root.addView(connect)
        val out = button("Sign out", false); root.addView(out)
        connect.setOnClickListener { toggle() }
        out.setOnClickListener {
            Vpn.down(this)
            val tok = prefs.getString("token", null)
            Thread { if (tok != null) Api.call("POST", "/api/app/logout", JSONObject(), tok) }.start()
            prefs.edit().remove("token").remove("name").remove("priv").remove("pub").apply()   // a new key next time, so another person can use this phone
            show()
        }
        refreshMe()
    }

    private fun loadInfo() {
        Thread {
            val r = Api.call("GET", "/api/app/info")
            if (r.ok) runOnUiThread { if (::notice.isInitialized) notice.text = r.json.optString("notice", "") }
        }.start()
    }

    private fun refreshMe() {
        val tok = prefs.getString("token", null) ?: return
        Thread {
            val r = Api.call("GET", "/api/app/me", null, tok)
            runOnUiThread {
                if (!::status.isInitialized || prefs.getString("token", null) == null) return@runOnUiThread
                when {
                    r.code == 401 -> { prefs.edit().remove("token").apply(); show(); message.text = "Please sign in again." }
                    r.ok -> {
                        val st = r.json.optString("status"); val days = r.json.optInt("daysLeft")
                        status.text = when (st) {
                            "active" -> if (Vpn.isUp(this)) "Connected. $days day${if (days == 1) "" else "s"} left." else "Ready. $days day${if (days == 1) "" else "s"} left."
                            "paused" -> "Your account is paused. Contact support."
                            else -> "Your VPN time has ended. Contact support to renew."
                        }
                        connect.isEnabled = st == "active" || Vpn.isUp(this)
                        connect.alpha = if (connect.isEnabled) 1f else 0.4f
                    }
                    else -> status.text = if (r.code == 0) "No internet connection." else r.error
                }
            }
        }.start()
    }

    private fun paint() {
        val up = Vpn.isUp(this)
        connect.text = if (up) "Disconnect" else "Connect"
        connect.background = bg(Color.parseColor(if (up) "#FF5D5D" else "#22C3A6"), 110)
        refreshMe()
    }

    private fun toggle() {
        if (busy) return
        if (Vpn.isUp(this)) { busy = true; Thread { Vpn.down(this); runOnUiThread { busy = false; paint() } }.start(); return }
        val ask = android.net.VpnService.prepare(this)   // Android's own "allow VPN" box, shown the first time
        if (ask != null) startActivityForResult(ask, ASK_VPN) else connectNow()
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == ASK_VPN) { if (resultCode == RESULT_OK) connectNow() else message.text = "The VPN needs your permission to start." }
    }

    private fun connectNow() {
        val tok = prefs.getString("token", null) ?: return
        var priv = prefs.getString("priv", null); var pub = prefs.getString("pub", null)
        if (priv == null || pub == null) { val k = Vpn.newKeys(); priv = k.first; pub = k.second; prefs.edit().putString("priv", priv).putString("pub", pub).apply() }
        val replace = replaceNext; replaceNext = false
        busy = true; connect.isEnabled = false; message.text = ""; status.text = "Connecting…"
        val key = priv; val publicKey = pub
        Thread {
            val body = JSONObject().put("publicKey", publicKey).put("deviceName", Build.MODEL ?: "Phone").put("replaceOldest", replace)
            val r = Api.call("POST", "/api/app/connect", body, tok)
            var err = ""
            if (r.ok) { try { Vpn.up(this, key, r.json.getJSONObject("tunnel")) } catch (e: Exception) { err = "Could not start the VPN: " + (e.message ?: "unknown error") } }
            runOnUiThread {
                busy = false; connect.isEnabled = true
                when {
                    r.code == 401 -> { prefs.edit().remove("token").apply(); show(); message.text = "Please sign in again." }
                    r.code == 409 && r.json.optBoolean("deviceLimit") -> {
                        AlertDialog.Builder(this).setTitle("Device limit reached").setMessage("This account is already used on the most devices it allows. Replace the oldest one with this phone?")
                            .setPositiveButton("Replace") { _, _ -> replaceNext = true; connectNow() }.setNegativeButton("Cancel", null).show()
                        paint()
                    }
                    !r.ok -> { message.text = r.error; paint() }
                    err.isNotEmpty() -> { message.text = err; paint() }
                    else -> paint()
                }
            }
        }.start()
    }
}
