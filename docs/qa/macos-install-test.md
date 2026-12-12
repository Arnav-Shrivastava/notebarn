# macOS install test (to be run by a person)

**Status: not run.** No downloaded Notebarn build has been installed on a Mac. Until this sheet is filled in, `INSTALL.md` gives no macOS steps: only steps that worked go there (stage O7, requirement 3).

Use a Mac that did **not** build the app. A build made on the same Mac is not quarantined and opens without a warning, which proves nothing.

## Before you start

1. Write down the macOS version (Apple menu, About This Mac), the chip (Apple silicon or Intel) and your name.
2. Download the `.dmg` and `SHA256SUMS` from the release page **with a web browser**. A file copied by USB stick or built locally is not quarantined.
3. In Terminal, in the download folder:

   ```sh
   shasum -a 256 Notebarn_*.dmg
   grep dmg SHA256SUMS
   ```

   The two long strings must match.

4. Open the `.dmg`, drag Notebarn to **Applications**, and eject the `.dmg`.
5. Check that the download is quarantined: `xattr /Applications/Notebarn.app` should list `com.apple.quarantine`.

## The three ways to try

Try them in this order. Between two methods, delete the app from Applications and drag it from the `.dmg` again, so each method starts from a blocked app.

| | Method | What to do | What to record |
|---|---|---|---|
| A | Open Anyway | Double-click Notebarn, close the warning, then open System Settings, Privacy and Security, scroll down to Security and click **Open Anyway** next to the Notebarn message. Confirm. | The exact words of both dialogs, and whether the app opened |
| B | Right-click Open | In Applications, Control-click (or right-click) Notebarn and choose **Open**. Apple removed this way round the warning in macOS 15, so expect it to fail there. | Whether the dialog offers an Open button |
| C | Last resort | In Terminal: `xattr -dr com.apple.quarantine /Applications/Notebarn.app`, then open the app. | Whether the app opened |

Also write down if macOS says the app "is damaged and can't be opened", and which method still worked then.

**Never** use `spctl --master-disable` or any setting that turns Gatekeeper off for the whole Mac, and never put such a step in the docs.

## After it opens

- [ ] The first-run screen appears and shows the "not code-signed" note.
- [ ] Create a page, quit, open again: the page is there, with no new warning.
- [ ] Settings, AI: save a key (any made-up text), quit, open again. Note any keychain prompt.
- [ ] Settings, About, "Check now" (turn update checks on first): it says whether a newer version exists and links to the release page. It does not offer to install.
- [ ] If you have a newer build: install it over this one by dragging it to Applications, open it, and note every warning or keychain prompt. Your page and settings should still be there.
- [ ] Uninstall: drag Notebarn to the Trash. The library stays in `~/Library/Application Support/Notebarn`.

## Results

| Date | Who | macOS version | Chip | A: Open Anyway | B: right-click Open | C: xattr | Notes |
|---|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |  |
