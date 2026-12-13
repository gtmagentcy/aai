#!/bin/sh
# Open a visible Chrome with AAI Lens loaded on a page (default https://gtmagentcy.com/aai/),
# side panel open, using the dedicated profile in .chrome-profile/. Chrome stays open.
#   sh extension/scripts/open.sh [url]
cd "$(dirname "$0")/.." && exec node scripts/open.mjs "$@"
