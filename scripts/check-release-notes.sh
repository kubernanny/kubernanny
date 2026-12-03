#!/usr/bin/env bash
# ==============================================================================
# check-release-notes.sh: the app's store release notes grow with the changes,
# so they are ready on release day (docs/RELEASING.md, "Release notes").
#
#   scripts/check-release-notes.sh <base-ref>        e.g. origin/main
#
# A pull request that changes the native app or its web UI (app/src, app/native,
# app/ios, app/android; tests and the recorded demo data do not count) must
# leave fastlane/release-notes/ different from the last app release (the newest
# app-v* tag): the first such change after a release rewrites them, later ones
# add to them. A change nobody would notice says so in the pull request text
# with a line "Release notes: none" (PR_BODY).
#
# Always: both files exist, are not empty, are at most 500 characters (Play's
# limit, which the release lanes enforce too) and contain no en or em dash.
# ==============================================================================
set -euo pipefail

BASE="${1:?usage: check-release-notes.sh <base-ref>}"
NOTES=fastlane/release-notes
fail=0

for locale in de-DE en-US; do
  file="$NOTES/$locale.txt"
  if [[ ! -s "$file" ]]; then
    echo "::error file=$file::$file is missing or empty"
    fail=1
    continue
  fi
  chars=$(python3 -c 'import sys; print(len(open(sys.argv[1], encoding="utf-8").read().strip()))' "$file")
  if (( chars > 500 )); then
    echo "::error file=$file::$chars characters, at most 500 (Google Play's limit)"
    fail=1
  fi
  if grep -q $'–\|—' "$file"; then
    echo "::error file=$file::no en or em dashes in the release notes"
    fail=1
  fi
done

changed=$(git diff --name-only "$BASE...HEAD" -- app/src app/native app/ios app/android \
  ':!app/public/demo' ':!*.spec.ts' ':!*.test.mjs' ':!**/src/test/**' ':!**/Tests/**')
if [[ -z "$changed" ]]; then
  echo "No change to the app: release notes not needed."
  exit $fail
fi

if grep -qiE '^\s*Release notes:\s*none\s*$' <<<"${PR_BODY:-}"; then
  echo "The pull request says \"Release notes: none\"."
  exit $fail
fi

last=$(git describe --tags --match 'app-v*' --abbrev=0 "$BASE" 2>/dev/null || true)
if [[ -n "$last" ]] && git diff --quiet "$last" HEAD -- "$NOTES"; then
  echo "::error::This changes the app, but $NOTES/ is still the text of $last."
  echo "Add what a user notices to $NOTES/de-DE.txt and en-US.txt (the first change after a release rewrites them),"
  echo "or write a line \"Release notes: none\" in the pull request text when nobody would notice."
  echo
  echo "App files changed:"
  sed 's/^/  /' <<<"$changed"
  exit 1
fi
echo "Release notes updated since ${last:-the start}."
exit $fail
