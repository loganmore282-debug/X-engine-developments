// pm2 process definition for the Snack backend on the Hostinger VPS (shared with Snack).
//
// Chosen over a raw systemd unit because this VPS deploys by SSH + rsync,
// not a package manager: pm2 gives `pm2 reload` (zero-downtime, the process
// re-execs itself and only drops the listening socket for the handoff),
// log rotation via `pm2-logrotate`, and `pm2 startup` to survive a reboot
// without hand-writing a unit file. A systemd unit remains a reasonable
// alternative if the owner prefers it; nothing else in this pipeline
// depends on pm2 specifically.
//
// Run from snack/deploy/ on the VPS: `pm2 start ecosystem.config.js`.
// The working directory is set explicitly so pm2 can be started from any
// cwd (a cron entry, a fresh SSH session) and still find server.js.
// Secrets live in secrets.local.js, next to this file, on the VPS ONLY --
// it is never committed (not tracked by the sparse git checkout this repo
// deploys with, since nothing ever runs `git add` on it there). A fresh
// clone has no such file, so this require is wrapped in try/catch rather
// than assumed to exist -- pm2 still starts (server.js's own env validation,
// e.g. service-account.js's loadServiceAccount, is what reports a missing
// secret loudly, not a crash here).
// Snack's secrets live OUTSIDE the git checkout, in /srv/snack-secrets/, so a
// pull can never overwrite them and Snack's own secrets file is never read.
let secrets = {};
try { secrets = require('/srv/snack-secrets/secrets.local.js'); }
catch (e) { try { secrets = require('./secrets.local.js'); } catch (e2) { secrets = {}; } }

// The Uganda copy (Telegram Mini App) is a SECOND process of the same code: its own port, its own database and backups, its own secrets, SNACK_REGION=ug.
// It is only defined once deploy/setup-uganda.sh has made its secrets file, so a server without it behaves exactly as before.
let ugSecrets = null;
try { ugSecrets = require('/srv/snack-ug-secrets/secrets.local.js'); } catch (e) { ugSecrets = null; }

const base = {
  script: '../server.js',
  cwd: __dirname,
  instances: 1,        // one process only: the money locks are in-process (see the note below)
  exec_mode: 'fork',
  max_restarts: 200,
  min_uptime: '15s',
  exp_backoff_restart_delay: 1000,
  kill_timeout: 12000,
  time: true,
};

module.exports = {
  apps: [
    ...(ugSecrets ? [{
      ...base,
      name: 'snack-ug-server',
      env: {
        NODE_ENV: 'production',
        UV_THREADPOOL_SIZE: '8',
        SNACK_REGION: 'ug',
        SNACK_TELEGRAM_ONLY: '1',   // sign-up and sign-in only inside Telegram (switchable in the Uganda admin: Settings)
        PORT: '3012',
        SNACK_DATA_DIR: '/srv/snack-ug-data',
        SNACK_BACKUP_DIR: '/srv/snack-ug-backups',
        ...ugSecrets,
      },
      out_file: '/root/.pm2/logs/snack-ug-server-out.log',
      error_file: '/root/.pm2/logs/snack-ug-server-error.log',
    }] : []),
    {
      name: 'snack-server',
      script: '../server.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      // The whole point of runTransaction being a fake, non-locking shim
      // (see snack/CLAUDE.md, "Money-safety invariants") is that money
      // credits are guarded by IN-PROCESS locks (withLock()). Cluster mode
      // or more than one instance would put two Node processes each holding
      // their own lock table, and the very race those locks exist to close
      // reopens. Never raise `instances` above 1 without redesigning that
      // locking to be cross-process (e.g. a real Mongo transaction, or a
      // Redis lock) first.
      env: {
        NODE_ENV: 'production',
        // the libuv thread pool does the password hashing, disk syncs and file work: 4 threads is the default, 16 keeps logins from queueing behind each other
        UV_THREADPOOL_SIZE: '16',
        ...secrets,
      },
      // A database outage at start-up must not make pm2 give up after a couple of minutes: keep trying, a little slower each time (up to ~15 s apart).
      max_restarts: 200,
      min_uptime: '15s',
      exp_backoff_restart_delay: 1000,
      // Room for the graceful stop in server.js (requests in flight finish, up to 10 s) before pm2 forces the process down.
      kill_timeout: 12000,
      out_file: '/root/.pm2/logs/snack-server-out.log',
      error_file: '/root/.pm2/logs/snack-server-error.log',
      time: true,
    },
  ],
};
