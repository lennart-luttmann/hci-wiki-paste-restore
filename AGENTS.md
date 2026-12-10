# HCI Wiki Paste Restore — agent notes

Browser extension for the FG HCI wiki (`wiki.hci.uni-hannover.de`) that restores
pasting into the editor textarea. One shared content script, two packages:
Firefox (adds a response filter) and Chromium (content script only).

This file is the single place for the reasoning. Source files keep only short
comments. `README.md` is the user-facing document and `CONTRIBUTING.md` covers
the build pipeline and releases; both are maintained separately.

## The bug

The edit page's textarea is a plain, enabled field:

```html
<textarea
    name="wikitext"
    dir="auto"
    cols="80"
    rows="10"
    id="wiki__text"
    class="edit"
>
…</textarea>
```

Nothing in the markup or CSS blocks it. The block comes from JavaScript
concatenated into the wiki's combined bundle, `lib/exe/js.php` (loaded `defer`),
as a self-invoking function near the end:

```js
(function () {
    const blockedNamespace = "teaching:w26:gmci";
    const allowedUsers = [
        "piabrandt",
        "dennisjaa",
        "kaybennet",
        "dannyz",
        "sbiradar",
        "michrod",
    ];
    const namespace = JSINFO.namespace || "";
    const user = JSINFO.pasteUser || "";
    if (
        namespace !== blockedNamespace &&
        !namespace.startsWith(blockedNamespace + ":")
    )
        return;
    if (allowedUsers.includes(user)) return;
    document.addEventListener(
        "paste",
        function (event) {
            if (event.target.matches("#wiki__text")) event.preventDefault();
        },
        true,
    );
    document.addEventListener(
        "beforeinput",
        function (event) {
            if (
                event.target.matches("#wiki__text") &&
                ["insertFromPaste", "insertFromPasteAsQuotation"].includes(
                    event.inputType,
                )
            ) {
                event.preventDefault();
            }
        },
        true,
    );
})();
```

Two things make it total:

1. **The allow-list never matches.** The guard reads `JSINFO.pasteUser`, but the
   server never emits that key — the page's `JSINFO` only contains
   `move_renameokay`, `plugins`, `id`, `namespace`, `ACT`,
   `useHeadingNavigation`, `useHeadingContent`. `user` is always `''`, so paste
   is blocked for everyone, including the six listed accounts.
2. **The listeners are capture-phase on `document`**, so handlers on the
   textarea cannot undo the `preventDefault()`.

The guard is scoped to `#wiki__text`; every other field on the page pastes
normally.

## Design: shield the event, do not reimplement the paste

The content script (`packages/core/src/paste-fix.js`) registers capture-phase
listeners for `paste` and `beforeinput` **on `window`** and, for `#wiki__text`,
calls `stopImmediatePropagation()` **without** `preventDefault()`.

Why this shape:

- Capture order is `window` → `document`, so the shield runs before the guard
  regardless of registration order. `stopImmediatePropagation()` then keeps the
  guard's listeners from ever firing.
- Not cancelling the default action means the **browser performs the paste**:
  native undo step, clipboard flavour handling, no `execCommand` dependency.
  This is why the deprecated `document.execCommand('insertText')` is _not_ on
  the happy path.
- `beforeinput` must be shielded too: cancelling `beforeinput` is what actually
  suppresses an insertion, so shielding only `paste` would leave the guard a
  second chance to block.
- Only if a listener got there first (`event.defaultPrevented`) does the script
  insert the text itself, via `execCommand` (still the only scripted insertion
  that becomes a single native undo step) with a `setRangeText` + `input`
  fallback. At `document_start` that branch is unreachable for page scripts and
  is purely defensive.
- No `clipboardRead` permission is needed: paste events carry their own
  `clipboardData` / `dataTransfer`.
- Everything is scoped to `#wiki__text`; other inputs are untouched.

## Layout

```
package.json                 npm workspaces, build entry points
scripts/build.mjs            assembles packages/*/dist
packages/core/src/paste-fix.js   shared content script (the actual fix)
packages/firefox/            MV3 manifest + background.js (response filter)
packages/chrome/             MV3 manifest, content script only
test/fixture.html            offline reproduction of the guard
```

`packages/*/dist` is generated and git-ignored. Never edit it: `npm run build`
overwrites it from `packages/core/src/paste-fix.js` and the per-browser files.

## Load

- **Firefox**: `about:debugging#/runtime/this-firefox` → _Load Temporary
  Add-on…_ → `packages/firefox/dist/manifest.json`. For a permanent install,
  zip `packages/firefox/dist` and sign it.
- **Chromium**: `chrome://extensions` → _Developer mode_ → _Load unpacked_ →
  `packages/chrome/dist`.

## Firefox response filter

`packages/firefox/src/background.js` rewrites `lib/exe/js.php` on the way in
with `browser.webRequest.filterResponseData` and deletes the guard via the
`GUARD` regex. This API is Firefox-only; Chromium's `declarativeNetRequest`
cannot rewrite response bodies, so the Chromium build has no equivalent.

This layer is **best effort**:

- It only sees network responses; a cached `js.php` never reaches `webRequest`.
- It depends on the minified shape of the guard. When the regex stops matching,
  the background logs `anti-paste guard not found in js.php; bundle format
changed?` — pasting still works because the content script is the primary fix.

## Configuration

- Editor selector: `TARGET_SELECTOR` in `packages/core/src/paste-fix.js`.
- Wiki host / paths: `matches` in each `manifest.json`, and `JS_BUNDLE` in
  `packages/firefox/src/background.js`.
- Guard pattern: `GUARD` in `packages/firefox/src/background.js`.
- No namespace logic is replicated anywhere: the fix does not care which
  namespace the page is in.

## Limits

- `text/plain` only; pasting images or files into the editor is not implemented.
- The Firefox response filter may miss cached bundles (see above).
- If the wiki changes the guard (different element id, or blocks by replacing
  the textarea), update `TARGET_SELECTOR` and re-check the page.
- The `defaultPrevented` self-insert branch is defensive and not exercised by
  the test setup.

## Verification

`test/fixture.html` reproduces the guard without touching the live wiki. Serve
it, temporarily allow the extension on localhost by adding
`"http://localhost/*"` to `content_scripts[0].matches` in both manifests,
rebuild and reload the extension:

```sh
python3 -m http.server -d test 8000
```

A synthetic `ClipboardEvent` cannot prove anything — it never inserts text.
Drive a real paste instead: Chromium headless ignores the Ctrl+V accelerator, so
use CDP `Input.dispatchKeyEvent` with `commands: ['paste']` (a trusted edit
command), after seeding the clipboard with `navigator.clipboard.writeText()`
(needs `Browser.grantPermissions` for `clipboardReadWrite`).

Expected with the extension loaded: the textarea receives the text, the page's
own paste counter stays at `0` (the guard never ran), and one undo removes the
paste as a single step. Without the extension: textarea stays empty and the
counter increments.
