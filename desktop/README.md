# Folio for the desktop

An [Electron](https://www.electronjs.org) window round the files the website serves. The app itself lives in the folders
above; nothing there is changed for the desktop.

| File | What it does |
| --- | --- |
| `main.cjs` | Serves the app under `app://folio`, opens files from the file manager, saves before closing, menus |
| `updates.cjs` | Looks for new versions among the releases on GitHub |
| `electron-builder.yml` | What goes into the installers |
| `build/installer.nsh` | "Open with" on Windows, without becoming the default for PDFs |
| `test/app.test.cjs` | Starts the real app and goes through all that |
| `test/update.test.cjs` | Builds two versions and lets the first update itself to the second |

## Working on it

Needs Node 22.12 or later.

```bash
npm ci
npm start        # the app, straight from the folders above
npm test
npm run test:update
npm run dist     # installers for this system, in dist/
```

## Making a release

On GitHub: **Actions ▸ Desktop ▸ Run workflow**, type the version (such as `1.0.0`) and start it. GitHub builds and tries the
apps on Windows, macOS and Linux and puts the installers into a **draft** release, to be looked over and published by hand
under Releases. Publishing sets the tag. A version like `1.1.0-beta.1` becomes a pre-release.

## Good to know

- **Not signed yet.** Windows shows a SmartScreen warning ("More info" ▸ "Run anyway"). macOS blocks the first start; it is
  allowed under System Settings ▸ Privacy & Security ▸ "Open Anyway".
- **Updates.** Folio looks among the published releases soon after it starts and once a day. The Windows app and the AppImage
  fetch a new version by themselves and put it in place when Folio is closed. On macOS (until the app is signed) and with the
  `.deb`, Folio says that there is one and opens the download. It can be switched off in the Help menu (Alt shows the menu on
  Windows and Linux). A release needs its `latest*.yml` files: the apps read them.
- **The library is the app's own**, apart from the website's. Books are moved with a backup from the one restored in the other.
- **Never change** the `app://folio` address (`main.cjs`), the `appId` or `productName`: libraries are found by them.
