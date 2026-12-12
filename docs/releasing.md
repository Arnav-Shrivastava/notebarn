# Releasing (for maintainers)

A release is a version tag. GitHub Actions builds the installers and publishes them with `SHA256SUMS`, a build attestation and the update manifest. Release builds are not code-signed ([ADR 0011](adr/0011-unsigned-releases.md)); no paid certificate or account is used.

## Toolchain

| Tool | Version | Pinned in |
|---|---|---|
| Rust | 1.99.1 | `rust-toolchain.toml` |
| Node.js | 22 | `.nvmrc` |
| pnpm | 12.18.0 | `package.json`, `packageManager` |
| Tauri CLI and crates | see the lock files | `pnpm-lock.yaml`, `apps/desktop/src-tauri/Cargo.lock` |
| CMake | 4.2 or newer | not pinned |
| C++ compiler | Visual Studio Build Tools (Windows), Xcode command line tools (macOS) | not pinned |
| Runner images | `windows-latest`, `macos-latest`, `ubuntu-latest` | not pinned |

The model, OCR sources and every action are pinned by SHA-256 or commit.

## Set up once

Do this in the **public** repository, never in a fork. **Done for `Arnav-Shrivastava/notebarn` on 2026-12-12** (steps 1 and 2); step 3 and the backup below are the maintainer's.

1. **The update key.** Make it on your own computer, outside any repository, with a long random password:

   ```sh
   pnpm --filter desktop exec tauri signer generate -w <private folder>/update.key
   ```

   The public half (`update.key.pub`) goes in `plugins.updater.pubkey` in `tauri.conf.json`, and its 16-character key ID goes in `.gitleaks.toml` (a test checks that the two agree, and that no tracked file holds a private key). The current key's ID is `17BC492CC10A5696`. Nothing was ever released with an earlier key. Never print the private half or paste it anywhere. If it is lost or leaked, see [the updater design](updater-design.md#if-the-update-key-is-lost-or-stolen).

2. **The `release` environment** (Settings, Environments), already made with a required reviewer and a deployment rule that allows only `v*` **tags**. Because GitHub cannot limit a tag to one branch, the workflow's first job also fails a tag whose commit is not on `main`. The key and its password are secrets of that environment, not of the repository:

   ```sh
   gh secret set TAURI_SIGNING_PRIVATE_KEY --env release < <private folder>/update.key
   gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --env release < <private folder>/update.key.password
   ```

   `gh secret list` (no `--env`) must list nothing: no secret belongs at repository level. With one maintainer, the reviewer is also the person who tagged. That means "required reviewer" is a pause before the key is used, not a second pair of eyes; add a second maintainer to the list when there is one.

3. **Protect the tags** (Settings, Rules): only maintainers can create `v*` tags.
4. Leave **immutable releases off**: the beta channel replaces one file in the `update-beta` release.

A pull request, from a fork or from a branch, runs neither `release.yml` nor anything that can read these secrets. `pnpm check:release` fails if the workflow's triggers or the secrets' reach change.

### Back up the update key (once, today)

The key exists in two places now: the release environment (where nobody can read it back) and the folder where it was made. If the folder is lost before it is backed up, the only way to ship an update that installed apps accept is lost with it. Do this, in order:

1. Copy `update.key` and `update.key.password` into one encrypted archive, for example a 7-Zip `.7z` with AES-256 or a VeraCrypt container. The archive passphrase is a third, different secret: put it in your password manager and write it on paper.
2. Put the archive on two offline media (for example two USB drives) kept in two different places. Do not put it in cloud storage that syncs from your computer, and do not email it.
3. Test the restore: open the archive on another day, sign a small test file with `tauri signer sign`, and check that the key ID in the signature starts the same way as the public key's (`17BC492CC10A5696`). Then delete the test file.
4. Only after step 3 works, delete the plain folder from this computer (and empty the recycle bin).
5. Write down who knows the passphrase and where the media are, in a place your successor will find ([handoff.md](handoff.md)).

## Cut a release

1. Set the same version in `package.json`, `apps/desktop/package.json`, `apps/desktop/src-tauri/tauri.conf.json` and `apps/desktop/src-tauri/Cargo.toml` (then `cargo check` to update the lock file), update `CHANGELOG.md`, and merge to `main`.
2. Optional: run **Desktop Build** from Actions to see that both installers still build.
3. Tag the merged commit and push the tag:

   ```sh
   git tag -a v1.2.3 -m "Notebarn 1.2.3"
   git push origin v1.2.3
   ```

   `v1.2.3-beta.1` or `v1.2.3-rc.1` makes a pre-release: only the beta channel sees it.
4. Approve the `release` environment when asked.
5. Check the release: the installer, the portable zip, the `.dmg`, `SHA256SUMS`, `latest.json` (not on a pre-release), and `gh attestation verify <file> --repo Arnav-Shrivastava/notebarn`.
6. Install it from the release page on a computer that did not build it, following only [INSTALL.md](../INSTALL.md).

**A bad release:** do not delete the tag or reuse a version. Fix it and release a higher version. To stop it being offered meanwhile, mark the release as a pre-release and mark the last good one as latest (stable channel); for the beta channel, upload the last good `beta.json` to `update-beta`.

## Without GitHub Actions

The same steps by hand. Use a clean clone of the tag on each system.

```sh
git checkout v1.2.3
pnpm install --frozen-lockfile
node tools/release.mjs check-tag v1.2.3
node tools/release.mjs build          # on Windows, and on a Mac; writes release-out/
```

Copy both systems' files into one `release-out/`, then on one computer:

```sh
export TAURI_SIGNING_PRIVATE_KEY_PATH=<private folder>/update.key
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(cat <private folder>/update.key.password)"
node tools/release.mjs sign
node tools/release.mjs manifest --tag v1.2.3     # --allow-missing to release one system only
node tools/release.mjs sums
node tools/release.mjs publish --tag v1.2.3 --dry-run   # shows the gh commands
node tools/release.mjs publish --tag v1.2.3
```

`publish` needs the [GitHub CLI](https://cli.github.com), authenticated with `gh auth login`. A release made this way has **no build attestation**: say so in its notes. The same is true of a release built by Actions while the repository is private: the workflow skips the attestation step with a warning (it checks `github.event.repository.visibility`) and still publishes, and attests every release after the repository is public.

## Rebuild and compare

Anyone can check what a release was built from:

```sh
gh attestation verify <file> --repo Arnav-Shrivastava/notebarn
```

That names the workflow run and the commit. To rebuild it, check out the tag and run `node tools/release.mjs build` with the toolchain above.

**Expect a different SHA-256.** The builds are not byte-for-byte reproducible: the linker and the installers write the time into the files, and the compilers on the runner images move. Nobody has made two builds match, so a different checksum says nothing either way. The checksum in `SHA256SUMS` is for checking a download, not a rebuild.

## If GitHub cannot be reached

Notebarn runs no server: installers, the update manifest and the checksums are GitHub release files.

- **A short outage.** Nothing to do. The app works as before. An automatic update check fails without a message; "Check now" says the release page could not be reached. Downloads resume when GitHub does.
- **A long outage, or the repository or account is lost.** Publish the last release's files with their `SHA256SUMS` somewhere else and announce the address wherever the project is known. Installed apps will not find it: they read only this repository and download only from its releases. Moving needs a new version with the new address, installed by hand. If GitHub still allows one last release, release that version first.
- **So that this is possible:** after each release, keep a copy of its files, a clone of the repository and the update key backup somewhere other than GitHub.
