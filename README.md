# Ember

Ember is a Windows browser built on native Chromium. It combines Chromium's profiles, renderer sandbox, tabs, navigation, downloads and extensions with Ember's compact shell, Favorite sidebar, EmberGlass surfaces and browsing shortcuts.

The native browser is maintained as a pinned Chromium patch stack plus a small resource overlay. Chromium source and build output stay outside this repository. The Electron implementation remains on `main` as a historical behavior oracle; `chromium-port` is the native project.

## Current features

- Compact horizontal tabs, native window controls, collapsible sidebar, Favorite sites and address field.
- Tab sleep/wake, recent uploads, New Tab search, Quick Searches, Copy Link, Ctrl+Tab switcher, and native split-tab drag targets.
- EmberGlass menus, dialogs and overlays with the official Ember branding.
- Three bundled New Tab wallpapers: Smoked Glass, Ember Glow (the default) and Frosted Landscape. Choose one under Settings → Appearance → Wallpaper → Default Wallpapers; each stays centred and crops to cover the page on resize. The off-by-default Translucent wallpaper toggle restores the Windows glass backdrop, disables image controls and keeps their selections for later.
- Optional Unsplash photo backgrounds for New Tab. Turn them on in Settings → Appearance, enter your own Unsplash Access Key and choose All photos or a specific Unsplash topic. No Secret Key is needed. Photos stay centered and crop to cover the page as its size changes; the search bar blurs the photo behind it.
- Selection conversions for currency, temperature, distance, weight, volume and time. Currency rates are fetched only for a recognized foreign-currency selection.

The selection popup, sidebar Extensions placement, New Tab photo option and corrected shell controls have passed focused source checks. A newly linked full browser still needs the runtime checks in [CHROMIUM_PORT_STATUS.md](CHROMIUM_PORT_STATUS.md).

Run 5 adds the five-button utility footer, real media controls, per-tab 0–200% audio gain and a reusable ChatGPT capture side page in source. Workspaces currently says “Work in progress”. Full-build runtime acceptance is pending; see [the native status record](CHROMIUM_PORT_STATUS.md).

## Build on Windows

Requirements: Windows x64, Visual Studio 2026 C++ tools, Windows SDK 10.0.26100, Python 3, Git, 7-Zip, at least 16 GiB RAM and sufficient free space on the work-root drive. The doctor reports exact missing requirements.
The standalone doctor uses the 100 GiB fresh-acquisition floor; a verified
`build --resume` checks the 60 GiB prepared-build floor.

```powershell
npm run chromium:doctor -- --work-root C:\src\ember-chromium
npm run chromium:prepare -- --work-root C:\src\ember-chromium
npm run chromium:build -- --work-root C:\src\ember-chromium --jobs 6 --resume
npm run chromium:package -- --work-root C:\src\ember-chromium
npm run chromium:run -- --work-root C:\src\ember-chromium
npm test
```

`--resume` keeps the prepared Chromium checkout and incremental build products. Omit it only when preparing a new work root. The package command places the managed Ember installer and portable ZIP in the external work root. `npm run chromium:check-patches` validates patch hunk counts; `npm run chromium:verify-patches` checks the stack against a pristine pinned source checkout.

See [chromium/README.md](chromium/README.md) for the patch/resource layout and [AGENTS.md](AGENTS.md) for development rules. [ROADMAP.md](ROADMAP.md) holds numbered feature specifications. Third-party material is credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Publish an Ember update

Install an updater-enabled Ember build once per person. For subsequent
releases, Ember checks the public GitHub release feed about 30 seconds after
startup and every six hours while running. **Settings → About Ember** can
check immediately. **Install update** downloads the release and verifies its
signed metadata and installer SHA-256. It runs the native per-user installer
over the existing installation, then offers **Relaunch** using Ember's normal
restart flow. The existing profile remains in place. Portable and system-wide
installs use their normal manual upgrade process.

The first updater-enabled build ships as **Ember 1.0.0**, with Windows build
`151.0.7922.174`. It uses the pinned Chromium `151.0.7922.173` source. The
already-built 1.0.0 installer can be published with that release title. Run
only the final command below to stage or confirm those existing assets.
Starting with the next build, About Ember displays the public version above
the technical build for troubleshooting.

For each subsequent release the bump command increments both numbers.
Use `--bump 1.1.0` in place of `--bump` to choose a specific higher Ember
version. Ember's Windows build timestamp stays tied to the pinned Chromium
revision. A release version bump therefore keeps the linker commands for
build tools such as Protobuf stable, so their generated headers can be
reused. The browser and installer still link when their inputs change.
With the prepared source current and the build stopped, run the following
from the Ember repository for the next release.

```powershell
npm run chromium:release -- --bump --work-root C:/src/ember-chromium
npm run chromium:prepare -- --work-root C:/src/ember-chromium
npm run chromium:build -- --work-root C:/src/ember-chromium --jobs 6 --resume
npm run chromium:package -- --work-root C:/src/ember-chromium
npm run chromium:release -- --work-root C:/src/ember-chromium
```

The last command prints the public release title (for example, **Ember 1.0.1**)
and the technical tag (for example, `ember-windows-151.0.7922.175`). It stages
`ember-installer-x64.exe` and `ember-update.json` under the work root's
`releases` directory. Use the printed title and exact tag on your draft
GitHub Release, attach both files and publish it as
**Latest**. Keep a published tag's assets immutable. Ember checks only
the latest stable release, so its two assets must be uploaded before
publication. [GitHub release asset links](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases)

The signing key is on the release PC at
`%LOCALAPPDATA%\v11exe\Ember Release Signing\ed25519.pem`. Keep a private backup.
The browser embeds only its public key. The staging command verifies the
key pair and the exact locally built installer before signing. GitHub receives
the signed manifest and the installer.

## Crash recovery and diagnostics

Patch 0072 automatically invokes Chromium's native session recovery after an unclean exit on Windows, without the Restore pages popup. The normal On startup setting still controls clean launches. Recovery restores the saved session; private windows do not recover. Linking and runtime acceptance are tracked in the native status record.

Windows already saves crash dumps on this machine in `%LOCALAPPDATA%\CrashDumps`. After another crash, run `npm run chromium:crashes` and tell Codex when it happened. The command copies the five newest `chrome.exe` dumps and writes debugger reports under `C:\src\ember-chromium\crash-reports`; it leaves the original dumps intact and sends nothing online. Other Chrome installations may use the same dump filenames, so diagnosis checks each dump's image path. Use `-- --installed-dir PATH` for another Ember version directory, or `-- --work-root PATH` for another build root.

Successful build/package commands preserve matching DLLs and PDBs under the external work root's `crash-symbols` directory, keyed by DLL hash (about 820 MiB per distinct build with the current files). Existing archives remain available after subsequent links. The collector uses matching symbols when present and explicitly reports when they are unavailable; it never forces a mismatched PDB.
