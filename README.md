# HCI Wiki Paste Restore

This is a small extension for Firefox, Chrome and their derivatives.

This extension enables clipboard pasting on the HCI wiki pages of the Leibniz University Hannover.

## Prerequisites

- NPM
- Firefox or Chrome

## Setup

### Firefox

Download the bundled extension from the latest release

_OR_

build the extension from source:

```bash
npm run build
```

Open your browser and go to `about:debugging`. Look for the option `Load temporary Add-on...`. In the file selection dialog, select the manifest at `packages/firefox/dist/manifest.json`.

### Chrome

Donwload the bundled extension from the latest release

_OR_

build the extension from source:

```bash
npm run build
```

Open your browser and go to `chrome://extensions`. Look for the option `Load unpacked`. In the file selection dialog, select the directory at `packages/chrome/dist`.
