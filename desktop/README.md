# Folio for the desktop

An [Electron](https://www.electronjs.org) window round the files the website serves. The app itself lives in the folders
above; nothing there is changed for the desktop.

| File | What it does |
| --- | --- |
| `main.cjs` | Serves the app under `app://folio`, opens files from the file manager, saves before closing, menus |
| `electron-builder.yml` | What goes into the installers |
| `build/installer.nsh` | "Open with" on Windows, without becoming the default for PDFs |
| `test/app.test.cjs` | Starts the real app and goes through all that |

## Working on it

Needs Node 22.12 or later.

```bash
npm ci
npm start        # the app, straight from the folders above
npm test
npm run dist     # installers for this system, in dist/
```

## Making a release

Push a version tag. GitHub builds and tries the apps on Windows, macOS and Linux and puts the installers into a **draft**
release, to be looked over and published by hand. A tag like `v1.1.0-beta.1` becomes a pre-release.

```bash
git tag v1.0.0 && git push origin v1.0.0
```

## Good to know

- **Not signed yet.** Windows shows a SmartScreen warning ("More info" ▸ "Run anyway"). macOS blocks the first start; it is
  allowed under System Settings ▸ Privacy & Security ▸ "Open Anyway".
- **No automatic updates.** A new version is installed over the old one, and the library stays.
- **The library is the app's own**, apart from the website's. Books are moved with a backup from the one restored in the other.
- **Never change** the `app://folio` address (`main.cjs`), the `appId` or `productName`: libraries are found by them.
