# Guide pictures

`pnpm guide:screenshots` makes the pictures used in the user guide. It starts the real app, works
in the labelled sample workspace, drives each screen, and saves the images to `docs/guide/images`
(which is not committed: they are rebuilt, and binary files would bloat the history).

```text
pnpm guide:screenshots                       every picture, each from the source its "target" names
pnpm guide:screenshots --target app --exe .  only the real desktop app (Windows), given a built exe
pnpm guide:screenshots --target web          only the browser stand-in, for any computer
pnpm check:guide-images                      tests, then lists any picture that is missing or old
```

The one command needs the debug build of the app, which it looks for at
`apps/desktop/src-tauri/target/debug/notebarn.exe` (make it with
`pnpm --filter desktop tauri build --debug`), and Windows. It first takes every picture whose
`target` is `app` (the default) from the real app, then the ones marked `web` from the browser stand-in
(starting the dev server if it is not running). Where the real app cannot be driven, use the hand
checklist at the end of this page.

The pictures for the website are then made from these: `pnpm build:site-images` writes the small AVIF, WebP
and PNG files to `apps/landing/assets/guide`, and `pnpm build:site` puts them in the pages.

## What it does

- Fixed window of 1440 by 900, saved at 2x (2880 by 1800), in light and dark.
- Names by feature, 29 pictures in all, each with `-dark` added for the dark version. The first nine
  are `library-import`, `reader-highlight`, `canvas-connect`, `citations-insert`, `verify-results`,
  `backup-restore`, `ai-settings`, `shortcuts-sheet` and `onboarding-tour`. The rest come from the
  worked examples (`zotero-*` and `review-*`, one per step) and the guide pages (`library-overview`,
  `trash-view`, `explore-tab`, `settings-online` and so on). Their screens are driven in
  `tools/guide-screenshots/extra.mjs`.
- The worked examples are run on a real, small input: the Zotero example imports
  `apps/landing/samples/sample-library.bib` (eight invented papers) through the real import window, so the
  numbers in the picture are the importer's own.
- Writes `images.json` next to them: image, app version, theme, alt text and caption. The alt
  text and caption come from `packages/guide-content/src/images.json`.
- Draws numbered markers from the `annotations` in that same file. Each has a CSS `selector`
  (usually a `data-tour` name) and a `label`; the markers are numbered in order, and the label
  is the explanation to give in the caption.
- Is safe to run again. `--only name,name` makes some of them, `--themes light` one theme,
  `--out <folder>` another place.
- `--check` lists any picture that is missing, or older than the app version in `package.json`.

## What it refuses

It always starts from a blank profile of its own (a new data folder, a new web view folder), so
it can never open a person's own library. It stops with a plain message if the first-run welcome
does not appear, or if the sample workspace banner is not on screen at any capture.

Before saving, it covers anything personal found on the page (the home folder, the user name,
email addresses, key-shaped text) and scans again. After saving, it reads each PNG's metadata and
the manifest, and stops if the current user name or home folder appears. `tools/guide-screenshots/lib.test.mjs`
keeps that check in the test run.

## Pictures that need care

- **ai-settings** shows "No key saved". Windows and macOS keep keys in the system store, which
  the tool cannot isolate, so the real app would show the computer's own state (and its model
  settings). That picture is marked `"target": "web"` and is taken from the browser stand-in, which
  has no key. The tool also stops if a key exists on the computer when it drives the real app.
- **verify-results** in the browser build shows nothing flagged, so it is taken from the real app. In
  the real app it switches online lookups off in its own blank profile, so the
  picture shows "Could not check" rows and nothing is sent anywhere. For a picture with real
  flags, take it by hand on a computer where you accept the lookups.
- The **import** pictures are only true in the real app: the browser stand-in returns a canned
  result that does not match the sample file.
- **settings-storage** stops short of the folder path, because the path holds the computer's user
  name. The picture shows the top of the page; the caption says to scroll down.
- The real app picture refuses to run if the check would ask public services.

## macOS and Linux

The real app can be driven only on Windows, where its web view can be reached. Use the browser
build there, or take the pictures by hand with this list:

1. Use a new profile (a blank data folder). Do not open your own library.
2. Set the window to 1440 by 900. Use the system capture at 2x (Retina) in light, then dark.
3. Go through the tour in the sample workspace and capture each screen in the table above.
4. Check the picture for your name, email, folder names and keys. Cover them or retake.
5. Save with the same file names and add the entry to `images.json`.
6. Run `pnpm check:guide-images`.
