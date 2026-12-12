> **ARCHIVED, NOT USED (2026-12-11).** Releases are not code-signed and not notarised (`docs/adr/0011-unsigned-releases.md`). The current instructions are `docs/releasing.md`. This runbook for paid certificates is kept as a record; do not follow it. Moved from `docs/release-signing.md`.

# Release & Code Signing Runbook

This document details the CI/CD release pipeline, the required GitHub Actions secrets for code signing and notarization, and the step-by-step procedures to prepare, verify, and publish desktop releases for Notebarn.

---

## 1. Overview & Security Model

Notebarn is a local-first desktop application built with Tauri v2. 

### Zero-Secrets CI Resilience
In alignment with our engineering standards (`AGENTS.md`):
- **No secrets, certificates, or keys are committed to the repository.**
- Both `.github/workflows/desktop-build.yml` and `.github/workflows/release.yml` are designed to build cleanly **without** signing credentials.
- Signing steps are strictly guarded with `if: secrets.<NAME> != ''`. When secrets are absent, the workflows skip the signing steps and generate unsigned / ad-hoc signed installable installers (`.dmg` for macOS; `.msi` and `.exe` for Windows).
- When credentials are added to repository secrets, the release workflow activates signing and notarization automatically without modifying workflow code.

---

## 2. Architecture Decisions: macOS Universal Binary

### Decision
For macOS, CI builds a single **Universal macOS Binary** (`universal-apple-darwin`) containing both `aarch64` (Apple Silicon) and `x86_64` (Intel) slices.

### Justification
1. **Zero-Friction User Experience**: Notebarn's users are students, PhD researchers, and academics. Requiring non-technical users to determine whether their laptop has Apple Silicon or Intel creates onboarding friction. A single Universal `.dmg` runs natively on any Mac without Rosetta 2 prompts or architecture mismatch errors.
2. **Notarization & Gatekeeper Efficiency**: Apple's `notarytool` notarizes one `.dmg` container rather than submitting separate requests for two discrete architectures, halving network overhead, rate-limit footprint, and CI wait times.
3. **Clean Distribution**: Releases present a single, canonical macOS installer (`Notebarn_<version>_universal.dmg`) alongside Windows installers (`.exe` NSIS installer and `.msi` WiX installer).

---

## 3. Required GitHub Secrets Reference

### 3.1 GitHub Environment Configuration: `release`

To protect sensitive code-signing certificates and updater keys from unauthorized access, store all signing credentials in a dedicated **GitHub Environment** rather than global repository secrets:

1. In the GitHub repository, navigate to **Settings > Environments > New environment**.
2. Name the environment **`release`**.
3. Under **Deployment protection rules**, enable **Required reviewers** and assign the repository owner or designated release maintainer.
4. (Optional) Under **Deployment branches and tags**, restrict deployments to tags matching `v*`.
5. Under **Environment secrets**, add the required secrets listed in the table below.

> [!IMPORTANT]
> Storing signing credentials inside the `release` environment ensures that:
> - Secrets are never accessible to arbitrary pull request builds, fork runs, or developer branches.
> - Any release build attempting to sign production installers requires explicit, human sign-off before credentials are decrypted on the runner.

### 3.2 Secrets Reference Table

Configure the following secrets within the **`release`** environment (or repository secrets during initial bootstrap):

| Secret Name | Platform | Purpose | Expected Value / Format |
|---|---|---|---|
| `APPLE_CERTIFICATE` | macOS | Developer ID Application certificate | Base64-encoded `.p12` file |
| `APPLE_CERTIFICATE_PASSWORD` | macOS | Password for the `.p12` certificate file | Plaintext password |
| `APPLE_SIGNING_IDENTITY` | macOS | Common name of the signing certificate | e.g. `Developer ID Application: Notebarn (TEAMID)` |
| `APPLE_ID` | macOS | Apple Developer Account email | Apple ID used for notarization |
| `APPLE_PASSWORD` | macOS | App-specific password for notarization | Generated via appleid.apple.com |
| `APPLE_TEAM_ID` | macOS | 10-character Apple Developer Team ID | e.g. `ABC1234XYZ` |
| `WINDOWS_CERTIFICATE` | Windows | Authenticode code-signing certificate | Base64-encoded `.pfx` file |
| `WINDOWS_CERTIFICATE_PASSWORD` | Windows | Password for the `.pfx` certificate | Plaintext password |
| `TAURI_SIGNING_PRIVATE_KEY` | Cross-platform | Ed25519 private key for Tauri auto-updater | Minisign private key string |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Cross-platform | Password protecting updater private key | Optional plaintext password |

---

## 4. Platform Signing Setup Runbooks

### 4.1 macOS Code Signing & Apple Notarization

To distribute macOS apps outside the Mac App Store without triggering Gatekeeper ("app is damaged" or "cannot be opened because the developer cannot be verified"), the app must be signed with an Apple Developer ID Application certificate and notarized by Apple.

#### Prerequisites
1. An active Apple Developer Program membership.
2. A machine running macOS with Xcode installed.

#### Step 1: Generate Developer ID Certificate
1. Sign in to [developer.apple.com](https://developer.apple.com) > **Certificates, Identifiers & Profiles**.
2. Create a new certificate: choose **Developer ID Application**.
3. Follow instructions to upload a Certificate Signing Request (CSR) from Keychain Access and download the `.cer` file.
4. Double-click the `.cer` file to import it into your macOS login keychain.

#### Step 2: Export Certificate as `.p12`
1. Open **Keychain Access** on macOS.
2. Under **My Certificates**, locate **Developer ID Application: Your Name/Org (TEAMID)**.
3. Expand the certificate to ensure the private key is visible underneath.
4. Select both the certificate and private key, right-click, and select **Export 2 items...**.
5. Choose format **Personal Information Exchange (.p12)** and set a strong password.
6. Note the exact certificate common name (this is `APPLE_SIGNING_IDENTITY`).

#### Step 3: Base64 Encode the Certificate
Run in your macOS terminal:
```bash
base64 -i DeveloperID.p12 -o DeveloperID.p12.base64
```
Copy the contents of `DeveloperID.p12.base64` and save as `APPLE_CERTIFICATE` in GitHub Secrets.

#### Step 4: Generate App-Specific Password for Notarization
1. Sign in to [appleid.apple.com](https://appleid.apple.com).
2. Go to **Sign-In and Security** > **App-Specific Passwords**.
3. Generate a password named `notebarn-ci-notarization`.
4. Store the generated password as `APPLE_PASSWORD` in GitHub Secrets.
5. Set `APPLE_ID` to your Apple account email, and `APPLE_TEAM_ID` to your 10-character team ID from developer.apple.com.

---

### 4.2 Windows Code Signing

Windows requires Authenticode signatures to prevent Microsoft Defender SmartScreen warnings ("Windows protected your PC").

#### Method A: Traditional PFX Certificate
1. Obtain an EV (Extended Validation) or Standard Code Signing Certificate from a CA (DigiCert, Sectigo, etc.).
2. Export the certificate and private key as a password-protected `.pfx` file.
3. Base64-encode the `.pfx` file:
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("certificate.pfx")) | Set-Content "cert_base64.txt"
   ```
4. Save the content of `cert_base64.txt` as `WINDOWS_CERTIFICATE` in GitHub Secrets.
5. Save the certificate password as `WINDOWS_CERTIFICATE_PASSWORD` in GitHub Secrets.

#### Method B: Microsoft Azure Trusted Signing (Cloud HSM)
For hardware-token-free cloud signing (recommended for modern distributed CI):
1. Create an **Azure Trusted Signing** account and certificate profile in the Azure Portal.
2. Register an Entra ID Service Principal with the `Trusted Signing Certificate Profile Signer` role.
3. Configure the following GitHub Secrets:
   - `AZURE_TENANT_ID`: Directory / Tenant ID.
   - `AZURE_CLIENT_ID`: Application / Service Principal Client ID.
   - `AZURE_CLIENT_SECRET`: Service Principal Secret.
   - `AZURE_SIGNING_ENDPOINT`: Regional URI (e.g. `https://eus.codesigning.azure.net/`).
   - `AZURE_SIGNING_ACCOUNT`: Account name.
   - `AZURE_SIGNING_PROFILE`: Certificate profile name.

---

### 4.3 Tauri Auto-Updater Signing Key (Phase 5)

Tauri's in-app updater requires an Ed25519 Minisign keypair.

#### Step 1: Generate Keypair
Run using the Tauri CLI:
```bash
pnpm --filter=desktop tauri signer generate -w ~/.tauri/notebarn.key
```
This generates:
- Private key: `~/.tauri/notebarn.key` (with an optional passphrase).
- Public key: `~/.tauri/notebarn.key.pub`.

#### Step 2: Store Secrets
1. Save the contents of `~/.tauri/notebarn.key` as `TAURI_SIGNING_PRIVATE_KEY` in GitHub Secrets.
2. If password-protected, save the passphrase as `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

#### Step 3: Phase 5 Activation
In Phase 5, when the Cloudflare R2 manifest endpoint is deployed:
1. Paste the string contents of `notebarn.key.pub` into `apps/desktop/src-tauri/tauri.conf.json`:
   ```json
   "plugins": {
     "updater": {
       "active": true,
       "endpoints": ["https://releases.example/{{target}}/{{arch}}/{{current_version}}"],
       "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6..."
     }
   }
   ```
2. Enable artifact generation in `tauri.conf.json`:
   ```json
   "bundle": {
     "createUpdaterArtifacts": true
   }
   ```
3. Register the updater plugin in `apps/desktop/src-tauri/src/lib.rs` and permissions in `capabilities/default.json`.

---

## 5. Release Procedures (Runbook)

### Step 1: Version Bump & Verification
1. Ensure the working tree is clean and all tests pass:
   ```bash
   pnpm lint
   pnpm typecheck
   pnpm test
   cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
   ```
2. Update versions in lockstep:
   - `package.json` (`"version"`)
   - `apps/desktop/package.json` (`"version"`)
   - `apps/desktop/src-tauri/Cargo.toml` (`[package] version`)
   - `apps/desktop/src-tauri/tauri.conf.json` (`"version"`)
3. Update `CHANGELOG.md` with release highlights.

### Step 2: Tag and Push
Create an annotated Git tag matching `v*`:
```bash
git tag -a v0.2.0 -m "Release v0.2.0"
git push origin v0.2.0
```

### Step 3: CI Execution
1. Pushing the `v*` tag triggers `.github/workflows/release.yml`.
2. The workflow executes the `build` matrix on `macos-latest` and `windows-latest`.
3. If signing secrets are present, artifacts are signed and notarized; otherwise, unsigned installers are produced.
4. The `release` job runs after both builds succeed, collecting all artifacts and creating a **Draft GitHub Release**.

### Step 4: Verify Draft Release
1. Navigate to **Releases** on GitHub.
2. Locate the newly created draft release `Notebarn v<version>`.
3. Verify the attached assets:
   - `Notebarn_<version>_universal.dmg` (macOS)
   - `Notebarn_<version>_x64-setup.exe` (Windows NSIS)
   - `Notebarn_<version>_x64_en-US.msi` (Windows WiX)
4. Download and test local execution:
   - **macOS Verification**:
     ```bash
     spctl --assess --type execute -v /Volumes/Notebarn/Notebarn.app
     codesign -dv --verbose=4 /Volumes/Notebarn/Notebarn.app
     ```
   - **Windows Verification**:
     ```powershell
     Get-AuthenticodeSignature .\Notebarn_<version>_x64-setup.exe
     ```
5. Review generated release notes and click **Publish release**.

---

## 6. Key Rotation & Expiration Procedures

1. **Annual Apple Developer Certificates**: Apple Developer ID Application certificates expire after 5 years, while Developer accounts renew annually. Re-export and update `APPLE_CERTIFICATE` prior to expiration. Existing installed apps remain functional.
2. **Windows Code Signing Certificates**: Standard/EV certificates expire every 1–3 years. Re-export and update `WINDOWS_CERTIFICATE` before expiration. Apps signed with a valid timestamp counter-signature remain trusted indefinitely even after certificate expiration.
3. **Emergency Key Compromise**:
   - macOS: Revoke certificate in Apple Developer portal. Re-issue and update GitHub Secret.
   - Windows: Request CA revocation and update secret.
   - Tauri Updater: Rotate Minisign keypair. Deploy an intermediate release signed by the old key that updates the embedded `pubkey`, then switch to the new private key.
