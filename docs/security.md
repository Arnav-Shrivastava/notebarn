# Security and your data

Notebarn has no account and no server. Your library lives on your computer. This page says what is
stored where, what an AI key can do, and what ever leaves the machine. How the app defends against
attacks is in [the threat model](threat-model.md); there is no security contact
([SECURITY.md](../SECURITY.md)).

## What is stored where

| What | Where |
|---|---|
| References, notes, pages, canvases, highlights, settings | `notebarn.db` in the data folder |
| Your PDFs and other stored files, citation styles, previews, search indexes | `library/` in the data folder |
| Backups | `backups/` in the data folder |
| Your OpenAI key and your OpenAlex key, if you add them | Your operating system's keychain |
| The pairing code of the browser extension | Your operating system's keychain |
| Window layout, theme and which view you last opened | The app's web view storage |

The data folder is:

- Windows: `%APPDATA%\Notebarn`
- macOS: `~/Library/Application Support/Notebarn`

Nothing is encrypted by Notebarn. Anyone who can use your computer account can read the library, as
they can read your other documents. Turn on your system's disk encryption (BitLocker or FileVault)
to protect it if the computer is lost.

### Backups

The app makes a backup every day while it is open, and before anything risky such as a change to
the database's layout. It keeps one for each of the last 7 days and the last 4 weeks, and you can restore one
from Settings → Backups.

- Backups hold a copy of every stored file, so they can roughly double the disk space your PDFs
  use.
- Files you **linked** from your own folders are not in a backup. An export carries them.
- Backups are on the same disk as the library. They do not help if the disk fails or the computer
  is stolen. For that, save an export (**Export library**) to another disk now and then. The format
  is described in [export-format.md](export-format.md).

Removing the app does not remove the data folder or the keychain entries. Delete them yourself if
you want them gone.

## What your AI key can do

AI features are off until you add your own OpenAI key and turn AI on.

- The key is kept in the operating system's keychain. It is not written to the database, so it is
  not in a backup or an export, and the app's screens never receive it.
- Notebarn sends it only to `api.openai.com`, for the AI actions you start and to check that it
  works.
- A key can spend money on your OpenAI account, within whatever you allow it. Use a key made for
  Notebarn alone, with only the permissions it needs and a monthly spending limit, and revoke it at
  OpenAI if you think someone else has it.

Before anything from your library is sent, you see what will be sent. You can tell a workspace not
to ask again, switch AI off for a workspace, or mark a single item **No AI**.

## What leaves your computer

Your library, PDFs, notes and highlights never leave the machine, except the passages you approve
for an AI action. There is no telemetry and no crash reporting. There is an update check, but it is off until you turn it on in Settings, About (it sends only the name "Notebarn", see [updater-design.md](updater-design.md)). Search, including
search by meaning, runs on your computer.

A request goes out only when you ask for something, or because you turned on an automatic check.
Settings → Online lookups lists every address the app can call, what it is used for and what is
sent, and lets you switch the lookup services off. In short:

| When you | What is sent |
|---|---|
| Look up a paper, check a link or follow a topic | An identifier, or a title and an author's surname, to a scholarly service such as Crossref or OpenAlex |
| Download a free PDF, or save a page from your browser | A request for that file |
| Check for retractions or download the journal list | A request for a public list; nothing about you |
| Use an AI feature | Your question and the passages you approved, with your key |

Any server you contact can see your internet address, as it can for any website.

## The browser extension

The extension talks to the app over `127.0.0.1`, which only your own computer can reach. It needs
the pairing code shown in the app before it can add anything. Web pages cannot use it.
