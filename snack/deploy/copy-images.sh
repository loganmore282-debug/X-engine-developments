#!/usr/bin/env bash
# Run as root:  bash /srv/snack-src/snack/deploy/copy-images.sh [--dry] [--overwrite] [--no-icon] [--no-products] [--by-position]
# Copies the pictures and banners you uploaded in the Cameroon Snack's admin panel (Banners, Home banner, announcement picture, icons, app icon, and the product pictures of Admin > Assets)
# into the Uganda Snack, through the two admin panels' own routes. The two admin passwords are read from the two secrets files and are never
# shown. Nothing is deleted; pictures the Uganda Snack already has are kept unless you add --overwrite. Try it first with --dry.
set -u
SNACK=${SNACK_DIR:-/srv/snack-src/snack}
node "$SNACK/deploy/copy-images.js" "$@"
