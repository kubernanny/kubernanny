# Working on Kubernanny

## App release notes grow with each change

The store release notes in `fastlane/release-notes/de-DE.txt` and `en-US.txt` are written with the change, not on release day: `npm run release` uses them as they are, and CI (`scripts/check-release-notes.sh`) fails a pull request that changes the app (`app/src`, `app/native`, `app/ios`, `app/android`; not tests or demo data) while the notes are still the text of the last `app-v*` tag.

When a change is something a user of the app notices:

- If the notes are still those of the last app release (`git diff --quiet $(git describe --tags --match 'app-v*' --abbrev=0) -- fastlane/release-notes`), replace them; otherwise add to them.
- Both languages, the same content. German with "du". No en or em dashes. At most 500 characters each (Google Play's limit): when it gets long, merge points and keep what matters most to a user.
- No platform-specific words: both stores get the same text.
- Say what the person sees or can do ("Ein „i“ an jedem Problem erklärt …"), not how it is built.
- Features that need a newer agent name the agent version ("Neu mit Agent 0.6.0: …").

A change nobody notices (refactor, tests, tooling): write a line `Release notes: none` in the pull request text instead.
