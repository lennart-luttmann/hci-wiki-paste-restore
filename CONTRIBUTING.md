# Contributing

Thanks for helping with HCI Wiki Paste Restore. This file covers the build
pipeline and how releases are produced. The bug analysis, design rationale and
limits live in [AGENTS.md](AGENTS.md); user-facing documentation is in
[README.md](README.md).

## Requirements

- Node.js 18 or newer (CI uses 22)
- npm — the repo is an npm workspace with **no third-party dependencies**

`package-lock.json` is committed. Keep it that way: the workflow prefers
`npm ci` when the lock file is present and falls back to `npm install`
otherwise, so a missing lock file degrades quietly instead of failing the
release.

## Layout

```
packages/core/          shared content script (the actual fix)
packages/firefox/       MV3 manifest + background.js (response filter)
packages/chrome/        MV3 manifest, content script only
scripts/build.mjs       assembles packages/*/dist
```

The browser packages only hold what differs between targets; everything that
restores pasting comes from `packages/core/src/paste-fix.js`.

## Build pipeline

```sh
npm ci                      # or npm install; links the workspaces
npm run build               # both targets
npm run build:firefox
npm run build:chrome
npm run clean               # remove packages/*/dist
```

`scripts/build.mjs` does the following for each target:

1. Clears `packages/<target>/dist`.
2. Copies that package's `manifest.json` and its browser-specific scripts.
3. Copies `packages/core/src/paste-fix.js` in as `dist/paste-fix.js`, so there
   is exactly one implementation of the fix.
4. Stamps the version from the root `package.json` into the manifest.
5. Fails the build if the manifest references a file that was not produced.

`packages/*/dist` is generated and git-ignored — never edit it by hand, the next
build overwrites it. To change the extension version, bump `version` in the root
`package.json`; both manifests inherit it.

Loading the result: Firefox via `about:debugging#/runtime/this-firefox` →
*Load Temporary Add-on…* → `packages/firefox/dist/manifest.json`; Chromium via
`chrome://extensions` → *Developer mode* → *Load unpacked* →
`packages/chrome/dist`.

Before opening a pull request, build both targets and check the behaviour with
`test/fixture.html` — a synthetic `ClipboardEvent` proves nothing, so use the
real-paste procedure described under *Verification* in AGENTS.md.

## Release automation

`.github/workflows/release.yml` builds both extensions and attaches the zips to
a GitHub release. It has two triggers:

- `release: published` — automatic, for normal releases.
- `workflow_dispatch` — manual, run from the default branch, with an optional
  `tag` input (empty = latest release).

Steps:

1. Resolve the release tag (event, input, or `gh release view`).
2. `actions/checkout` of that tag and `actions/setup-node` (Node 22, no npm
   cache — there is nothing to cache).
3. `npm ci` when a lock file is committed, `npm install` otherwise, then
   `npm run build`.
4. Compare the tag with the root `package.json` version and warn if they differ
   — a mistyped tag must not block a release, but the manifests are stamped
   from `package.json`.
5. Zip each `packages/*/dist` from inside the directory, so `manifest.json`
   ends up at the zip root (required by `about:debugging` and `web-ext sign`).
6. Upload both archives with `gh release upload --clobber`, which makes re-runs
   idempotent.

Artifacts:

```
hci-wiki-paste-restore-firefox.zip
hci-wiki-paste-restore-chrome.zip
```

The names deliberately carry no version: the README links to
`.../releases/latest/download/<name>`, which only resolves when the asset name
is identical in every release. `--clobber` replaces the previous uploads, so
re-running a release does not accumulate duplicates.

### Which copy of the workflow runs

For `release` events GitHub reads the workflow file **from the tagged commit**,
and re-running a run replays that same commit and ref. So:

- A release whose tag predates a workflow change keeps running the old workflow
  — re-running cannot fix it.
- To apply a workflow change to an existing release, dispatch the workflow
  manually from the default branch (Actions → *release* → *Run workflow*, leave
  the tag empty for the latest release). That run uses the current workflow
  file and still uploads to the existing release.
- New tags must be cut from a commit that already contains the workflow you
  want.

### Shipping a release

1. Bump `version` in `package.json` (the tag should match, with or without a
   leading `v`).
2. Merge, then publish a GitHub release with that tag.
3. The workflow attaches both zips. If it fails, fix the cause and either
   re-run it or dispatch it manually; `--clobber` replaces previous uploads.

The Firefox archive is **unsigned**. Temporary installs work as-is; a permanent
install needs signing (`web-ext sign --api-key … --api-secret …` or an AMO
upload). Signing is not automated, since it requires credentials the repository
does not have.
