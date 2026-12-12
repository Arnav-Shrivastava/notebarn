# Install Notebarn

**Release builds are not code-signed.** The project has no paid certificate, so Windows and macOS cannot tell who published a download and will warn you the first time. The reasons are in [ADR 0011](docs/adr/0011-unsigned-releases.md). The safest route is to [build it from source](#build-from-source). If you download a release, [check its SHA-256](#check-your-download) before you open it.

> No release has been published yet. Downloads will appear on the [release page](https://github.com/Arnav-Shrivastava/notebarn/releases); until then, build from source.

## Windows

Windows 10 (1809 or newer) or Windows 11, 64-bit. Pick one of:

| File | What it is |
|---|---|
| `Notebarn_<version>_x64-setup.exe` | The installer. Installs for your user only, with a Start menu entry. It does not update itself: [see Update](#update). |
| `Notebarn_<version>_x64-portable.zip` | No installer. Extract it and run `notebarn.exe`. It does not update itself, and `notebarn://` links are not registered. |

Both keep your library in `%APPDATA%\Notebarn`, not in the program's folder.

### Installer

1. [Check the download](#check-your-download).
2. Double-click the file. Windows SmartScreen shows **Windows protected your PC**.
3. Click **More info**. It shows the file name and "Unknown publisher".
4. Check the file name is the one you downloaded, then click **Run anyway**.
5. Follow the installer.

### Portable zip

1. [Check the download](#check-your-download).
2. Right-click the zip, choose **Extract All**, and open the folder.
3. Double-click `notebarn.exe`. If SmartScreen appears, click **More info**, then **Run anyway**.

It needs the Microsoft Edge WebView2 runtime, which is part of Windows 11 and of most Windows 10 computers. If no window appears, install it from Microsoft.

> **Not yet checked on a clean profile.** These SmartScreen steps are how Windows normally behaves with an unsigned download; they have not been run on a fresh Windows 10 or 11 account with a published Notebarn release. See [the test sheet](docs/qa/windows-install-test.md).

### When there is no "Run anyway"

- **Smart App Control** (some Windows 11 computers) blocks unsigned programs and offers no way to allow one program. Do not turn it off for Notebarn: you cannot always turn it back on, and it protects the whole computer. Build from source instead, or use another computer.
- **A Notebarn window with a coloured border** means your antivirus has opened it in a sandbox, to watch what a program it does not know does. Norton 360 on Windows 11 does this for about half a minute at a start, including the restart after you restore a backup or import a library. **Do not work in that window:** what you do in a sandbox may be thrown away. Wait for the ordinary window. If your download matches its SHA-256, your antivirus may let you add an exception for this one program.
- **Work or school computers** may block unsigned programs by policy. Ask whoever manages the computer.
- **Antivirus** may flag a program few people have downloaded. Check the SHA-256; if it matches, report the false positive to your antivirus maker rather than switching the antivirus off.

## macOS

macOS 10.15 or newer, Apple silicon and Intel (one `.dmg` for both).

**Nobody has installed a downloaded build on a Mac.** An automated job only checks that the app starts on a GitHub Mac. The steps below are how macOS normally treats an app that is not signed or notarised: **treat them as untested**, and [say what you saw](docs/qa/macos-install-test.md).

1. [Check the download](#check-your-download).
2. Open the `.dmg` and drag Notebarn to **Applications**.
3. Open Notebarn. macOS says it cannot check the app. Close that message; do not move the app to the Trash.
4. **macOS 15 or newer:** open System Settings, **Privacy & Security**, scroll to Security, and click **Open Anyway** beside the line about Notebarn. **macOS 14 or older:** in Applications, hold Control and click Notebarn, choose **Open**, then **Open** again.

You can also [build from source](#build-from-source): a program you build on your own Mac opens without a warning. Never turn Gatekeeper off for your whole Mac to run Notebarn, whatever a page elsewhere tells you.

## Check your download

Every release has a file called `SHA256SUMS` with one line for each download. Work out the SHA-256 of your file and compare it with its line. All 64 characters must match; if they do not, delete the file and download it again from the release page.

Windows (Command Prompt or PowerShell, in the folder with the file):

```
certutil -hashfile Notebarn_<version>_x64-setup.exe SHA256
```

macOS (Terminal):

```sh
shasum -a 256 Notebarn_<version>_universal.dmg
```

A matching checksum says your file is the one on the release page. It does not say who made it. With the [GitHub CLI](https://cli.github.com) you can also check which workflow run in this repository built it:

```
gh attestation verify <file> --repo Arnav-Shrivastava/notebarn
```

## Build from source

You need Git, [Node.js](https://nodejs.org) (the version in `.nvmrc`), pnpm (`corepack enable`), [Rust](https://rustup.rs) 1.90 or newer, CMake and a C++ compiler: the Visual Studio Build Tools with "Desktop development with C++" on Windows, the Xcode command line tools on macOS.

```sh
git clone https://github.com/Arnav-Shrivastava/notebarn.git
cd notebarn
git checkout v<version>          # the release you want
pnpm install --frozen-lockfile
pnpm --filter desktop tauri build
```

On Windows, clone into a folder with a short path, such as `C:\src\notebarn`: in a deep folder the C compiler can fail with `error C1056`.

The first build takes a long time and downloads the search model and the OCR engine, each checked against a pinned SHA-256. The result is in `apps/desktop/src-tauri/target/release/bundle/`.

## Update

Notebarn does not look for updates unless you turn that on, on the first-run screen or in **Settings, About**. What a check sends is written in [the updater design](docs/updater-design.md#what-a-check-sends).

**Version 1.0 never installs an update itself** ([ADR 0012](docs/adr/0012-handoff.md)). The project is not actively developed, so it does not ask you to trust an update key that nobody may be holding. With checks on, Notebarn only says that a newer version exists and links to the [release page](https://github.com/Arnav-Shrivastava/notebarn/releases); with checks off, you look there yourself. **Look now and then: an old version may have a security problem that nothing in the app will tell you about.**

To update, on any system: download the new version from the release page, [check it](#check-your-download), and install it the same way as the first time. On macOS, drag the new app over the old one in Applications; on Windows, run the new installer or replace the portable folder. Your library stays where it is, and Notebarn backs it up before a newer version changes its format.

**Do not go back to an older version** on a library a newer one has opened. The older version will say the library is newer and refuse to open it, to protect your data. Restore a backup from before the update if you must.

## Uninstall

- **Windows installer:** Settings, Apps, Installed apps, Notebarn, **Uninstall**.
- **Windows portable:** delete the folder.
- **macOS:** drag Notebarn from Applications to the Trash.

Uninstalling keeps your library. To delete it too, **after exporting anything you want to keep**:

| | Library | Other files |
|---|---|---|
| Windows | `%APPDATA%\Notebarn` | `%LOCALAPPDATA%\in.notebarn.app`, `%APPDATA%\in.notebarn.app` |
| macOS | `~/Library/Application Support/Notebarn` | `~/Library/WebKit/in.notebarn.app`, `~/Library/Caches/in.notebarn.app` |

Keys you saved (for AI or lookups) are in Windows Credential Manager or the macOS Keychain, under names that start with `in.notebarn`. Remove them in Settings before you uninstall, or delete them there.
