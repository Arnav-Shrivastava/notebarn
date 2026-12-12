# The Notebarn export format

An export is one `.zip` file holding your whole library: the database, every stored file and a
manifest with a SHA-256 checksum for each. Nothing in it is encrypted or in a private format. You
can open it with any zip tool and read the database with any SQLite tool.

This is **format version 1**.

## Layout

```text
manifest.json
database.sqlite
library/files/<first two characters of the checksum>/<checksum>.<extension>
library/styles/…           citation styles you added
library/thumbnails/…       page previews
library/index/…            search indexes; they can be made again
linked/<attachment id>/<file name>
```

- `database.sqlite` is a complete copy of your library database, as one file. Its tables are
  described in [db-schema.md](db-schema.md).
- Everything under `library/` is the app's library folder. A stored file is named by the SHA-256
  of its content, and the `blob` table records its path.
- `linked/` carries a copy of each file you linked to in your own folders instead of copying it
  into the library.

## manifest.json

```json
{
  "format": "notebarn-export",
  "formatVersion": 1,
  "appVersion": "0.7.0",
  "schemaVersion": 26,
  "createdAt": "2026-12-10T10:00:00Z",
  "references": 20000,
  "attachments": 501,
  "files": [{ "path": "database.sqlite", "sha256": "…", "sizeBytes": 12345 }],
  "linkedFiles": [{ "attachmentId": "…", "path": "linked/…/thesis draft.pdf" }]
}
```

`files` lists every entry except the manifest itself. `references` and `attachments` count what is
not in the Trash.

## What is not in an export

- Your AI key and anything else in the operating system's keychain.
- "Don't ask again" for the AI "what will be sent" preview. It is switched back on after an import,
  so the first AI action on the new computer shows the preview again.
- Backups, and files linked from a network drive or that were missing when you exported. The app
  says how many files were missing.

## What importing does

Importing **replaces** the library on that computer. The app first checks the whole export in a
separate folder, then restarts and puts it in place. The library you had is saved as a backup, which
you can restore from Settings → Backups.

A linked file keeps its link if the original is still at the same place with the same content.
Otherwise the copy in the export is stored in the library.

An export is treated as untrusted. It is refused, and your library is left as it was, if:

- an entry name is not on the list above, or tries to leave the folder;
- a file does not match the size and checksum in the manifest, or the export would unpack to far
  more than its own size;
- the database is damaged, comes from a newer version of the app, or holds a trigger, view or
  virtual table that Notebarn does not create.

A search index that holds anything unexpected is left out and made again.

## Reading an export without Notebarn

```sh
unzip notebarn-export.zip -d my-library
sqlite3 my-library/database.sqlite "SELECT title, doi FROM reference WHERE deleted_at IS NULL;"
```

The files for one reference:

```sql
SELECT r.title, a.filename, b.storage_path
FROM reference r
JOIN attachment a ON a.reference_id = r.id
JOIN blob b ON b.id = a.blob_id;
```

`storage_path` is relative to the `library/` folder.
