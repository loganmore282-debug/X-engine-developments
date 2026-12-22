package com.ugvpn.app

import android.content.Context
import com.wireguard.android.backend.GoBackend
import com.wireguard.android.backend.Tunnel
import com.wireguard.config.Config
import com.wireguard.config.InetEndpoint
import com.wireguard.config.InetNetwork
import com.wireguard.config.Interface
import com.wireguard.config.Peer
import com.wireguard.crypto.Key
import com.wireguard.crypto.KeyPair
import org.json.JSONObject
import java.net.InetAddress

/** The WireGuard tunnel. One backend for the whole app. */
object Vpn {
    private var backend: GoBackend? = null
    private val tunnel = object : Tunnel {
        override fun getName() = "ugvpn"
        override fun onStateChange(newState: Tunnel.State) {}
    }

    private fun backend(ctx: Context): GoBackend {
        val b = backend ?: GoBackend(ctx.applicationContext)
        backend = b
        return b
    }

    fun isUp(ctx: Context): Boolean = try { backend(ctx).getState(tunnel) == Tunnel.State.UP } catch (e: Throwable) { false }

    /** Builds the tunnel from the server's answer and the phone's own private key, then switches it on. */
    fun up(ctx: Context, privateKey: String, t: JSONObject) {
        val iface = Interface.Builder()
            .addAddress(InetNetwork.parse(t.getString("address")))
            .setKeyPair(KeyPair(Key.fromBase64(privateKey)))
            .setMtu(t.optInt("mtu", 1280))
        val dns = t.getJSONArray("dns")
        for (i in 0 until dns.length()) iface.addDnsServer(InetAddress.getByName(dns.getString(i)))
        val peer = Peer.Builder()
            .setPublicKey(Key.fromBase64(t.getString("serverPublicKey")))
            .setPreSharedKey(Key.fromBase64(t.getString("presharedKey")))
            .setEndpoint(InetEndpoint.parse(t.getString("endpoint")))
            .setPersistentKeepalive(t.optInt("keepalive", 25))
        val allowed = t.getJSONArray("allowedIps")
        for (i in 0 until allowed.length()) peer.addAllowedIp(InetNetwork.parse(allowed.getString(i)))
        val config = Config.Builder().setInterface(iface.build()).addPeer(peer.build()).build()
        backend(ctx).setState(tunnel, Tunnel.State.UP, config)
    }

    fun down(ctx: Context) {
        try { backend(ctx).setState(tunnel, Tunnel.State.DOWN, null) } catch (e: Exception) { /* already down */ }
    }

    /** A fresh key pair made on the phone. The private half never leaves it. */
    fun newKeys(): Pair<String, String> {
        val k = KeyPair()
        return Pair(k.privateKey.toBase64(), k.publicKey.toBase64())
    }
}
