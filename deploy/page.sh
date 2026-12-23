#!/usr/bin/env bash
# Builds the page of the commit that is checked out here, for the hosted server, into a new folder, and looks through it
# for keys and this computer's paths. It uploads nothing: the last lines say how.
#   bash deploy/page.sh <new folder> [server address] [page address]
set -euo pipefail
to=${1:?a new folder for the page}
server=${2:-https://zinuk-api.201-18-198-162.sslip.io}
page=${3:-https://zinuk-stellar.vercel.app}
cd "$(dirname "$0")/.."
[ ! -e "$to" ] || { echo "$to exists already. Name a new one."; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "There are changes here that no commit has."; exit 1; }
[ ! -e apps/app/dist ] || { echo "The phone app is built here and would go along. Use a clean checkout."; exit 1; }
commit=$(git rev-parse HEAD)
pnpm --filter @zinuk/sdk build
VITE_ZINUK_API=$server pnpm --filter @zinuk/web build
mkdir -p "$to"
cp -R apps/web/dist/. "$to/"
cp deploy/vercel.json "$to/vercel.json"
echo "$commit" > "$to/commit.txt"
# A shared link shows its picture only with a full address.
perl -pi -e "s|content=\"/pond/social.jpg\"|content=\"$page/pond/social.jpg\"|" "$to/index.html"
grep -q "$page/pond/social.jpg" "$to/index.html" || { echo "The share picture has no full address."; exit 1; }
grep -rq "$server" "$to/assets" || { echo "The page doesn't know its server."; exit 1; }
if grep -rlE 'sk-ant-|PRIVATE KEY|(^|[^A-Z2-7])S[A-Z2-7]{55}([^A-Z2-7]|$)|/Users/|/Volumes/' "$to"; then echo "Look at the files above first."; exit 1; fi
if find "$to" -name '*.map' -o -name '.env*' | grep .; then echo "These don't belong online."; exit 1; fi
echo "Ready: $commit in $to"
echo "  cd $to && vercel deploy --prod --yes --project zinuk-stellar"
echo "  The first upload of a new project is public at once, with --target=preview too."
