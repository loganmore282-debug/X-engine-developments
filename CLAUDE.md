# LOCAL VPN (code name ugvpn) - project memory

WireGuard (UDP) VPN for the owner's members in Uganda. Sign-in is a NAME + PASSWORD made by the owner in the admin panel; there are no files or QR codes for people (owner's rule). The Android app signs in, makes its OWN WireGuard keys on the phone, sends only the public key and gets the tunnel details back. The server never sees a private key.

- Server: `server.js` (Express, pm2 `ugvpn-server`, port 3014, runs as root because it runs `wg` and `nft`), `lib/` (keys, ipnet, geo, firewall, wg, store), admin page `admin/` (plain JS, strict CSP, secret path from `ADMIN_PATH`).
- Data: `/srv/ugvpn-data/vpn.json` (daily backups in `/srv/ugvpn-backups`), secrets `/srv/ugvpn-secrets/secrets.local.js` (ADMIN_KEY, ADMIN_PATH, VPN_ENDPOINT). Never commit secrets.
- VPS: interface `ugwg0`, tunnel network 10.66.0.0/22 (server 10.66.0.1), UDP 51820, panel preview `http://<ip>:8114` -> 3014. Scripts: `deploy/setup.sh` (first time), `update.sh`, `show-links.sh`, `set-secret.sh`.
- Uganda only = nftables table `inet ugvpn`: the VPN port drops every source address outside the Uganda list (loaded from AFRINIC, fallback ipdeny, refreshed weekly). Only enforced once >= 20 ranges are loaded (an empty list would lock everyone out). Admin can add "always allowed" addresses. The VPS is NOT in Uganda, so users do not get a Ugandan exit address. Mobile data abroad / some roaming SIMs look foreign and are blocked.
- nft cannot read a pipe: the ruleset is written to `rules.nft` and applied with `nft -f file` (also what wg-quick loads after a reboot).
- Peers are added/removed with `wg set` (preshared key through stdin) and reconciled every minute and after every change, so paused/expired people drop off at once.
- Tests: `NODE_PATH=$(npm root -g) node test/run-all.js` (fake `wg`/`nft` in `test/fakebin`; the firewall test uses the real `nft -c` when allowed). Nothing is tested against a real WireGuard here.
- Android app: `android/` (Kotlin, WireGuard tunnel library). It could NOT be compiled in the build environment (no Android SDK); it is built by the GitHub Actions workflow.
