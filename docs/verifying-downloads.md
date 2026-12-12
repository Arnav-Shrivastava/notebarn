# Checking a downloaded installer

Release builds are **not code-signed** ([ADR 0011](adr/0011-unsigned-releases.md)). Windows and macOS cannot tell who published one, so check it yourself. The short version is in [INSTALL.md](../INSTALL.md#check-your-download).

## The checksum

Every release carries a file named `SHA256SUMS` with one line for each download. Download your file and `SHA256SUMS` from the same release page, into one folder.

**Windows (Command Prompt or PowerShell)**

```
certutil -hashfile <file name> SHA256
findstr "<file name>" SHA256SUMS
```

The two long strings must be the same. Upper and lower case do not matter.

**macOS (Terminal)**

```sh
shasum -a 256 <file name>
shasum -a 256 --check --ignore-missing SHA256SUMS
```

Your file must report `OK`.

A matching checksum shows that your file is the one on the release page and was not damaged on the way. It does not show who made it: someone who could replace a file on the release page could replace `SHA256SUMS` too.

## The build attestation

GitHub records which workflow run, from which commit, produced each file of a release built by Actions. With the [GitHub CLI](https://cli.github.com):

```
gh attestation verify <file> --repo Arnav-Shrivastava/notebarn
```

This is stronger than the checksum: it cannot be made by editing the release page. It says where the file was built, not that the code in it is good. A release made without Actions has none, and says so in its notes. **So does a release built while the repository is private:** GitHub refuses attestations for a private repository, so the release workflow skips that step, prints a warning that nothing was attested, and carries on; the same workflow attests once the repository is public. A release candidate from a private repository can be checked with `SHA256SUMS` only.

## What neither does

Neither makes Windows or macOS recognise a publisher, so the warnings still appear. Building from source is the route that needs no trust in a download ([INSTALL.md](../INSTALL.md#build-from-source)).
