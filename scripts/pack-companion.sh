#!/bin/sh
# Builds public/companion/tubesniper-companion.zip from companion/ (run after changing the companion)
set -e
cd "$(dirname "$0")/.."
rm -rf /tmp/tsc && mkdir -p /tmp/tsc/tubesniper-companion
cp -r companion/* /tmp/tsc/tubesniper-companion/
rm -f public/companion/tubesniper-companion.zip
(cd /tmp/tsc && zip -qr -X "$OLDPWD/public/companion/tubesniper-companion.zip" tubesniper-companion)
echo "packed $(ls -l public/companion/tubesniper-companion.zip | awk '{print $5}') bytes"
