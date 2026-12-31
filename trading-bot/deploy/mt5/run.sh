#!/usr/bin/env bash
# Started by pip-mt5.service: an invisible screen for the terminals, then the service itself.
( while :; do Xvfb :98 -screen 0 1024x768x16 -nolisten tcp >/dev/null 2>&1; sleep 1; done ) &
for _ in $(seq 50); do [ -S /tmp/.X11-unix/X98 ] && break; sleep 0.1; done
export DISPLAY=:98
exec "$NODE" /opt/pip-mt5/app/bridge.js
