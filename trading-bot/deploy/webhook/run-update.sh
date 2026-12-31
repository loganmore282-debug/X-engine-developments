#!/bin/bash
# What the hook runs. The ONLY thing it may do as root (via one sudo rule that allows exactly this command with no arguments).
exec /usr/bin/sudo -n /opt/trading-bot/update.sh
