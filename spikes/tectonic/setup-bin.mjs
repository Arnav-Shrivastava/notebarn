// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const binDir = path.resolve(__dirname, 'bin');
fs.mkdirSync(binDir, { recursive: true });

const isWindows = process.platform === 'win32';
const isMac = process.platform === 'darwin';

const TECTONIC_VERSION = '0.17.0';

async function downloadBinary() {
  if (isWindows) {
    const exePath = path.join(binDir, 'tectonic.exe');
    if (fs.existsSync(exePath)) {
      console.log(`Tectonic binary already exists at ${exePath}`);
      return;
    }
    const url = `https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${TECTONIC_VERSION}/tectonic-${TECTONIC_VERSION}-x86_64-pc-windows-msvc.zip`;
    console.log(`Downloading Tectonic for Windows from ${url}...`);
    const zipPath = path.join(binDir, 'tectonic.zip');
    execSync(`powershell -Command "Invoke-WebRequest -Uri '${url}' -OutFile '${zipPath}'; Expand-Archive -Path '${zipPath}' -DestinationPath '${binDir}' -Force; Remove-Item '${zipPath}'"`);
    console.log(`Extracted tectonic.exe successfully.`);
  } else if (isMac) {
    const arch = process.arch === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin';
    const binaryPath = path.join(binDir, 'tectonic');
    if (fs.existsSync(binaryPath)) {
      console.log(`Tectonic binary already exists at ${binaryPath}`);
      return;
    }
    const url = `https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${TECTONIC_VERSION}/tectonic-${TECTONIC_VERSION}-${arch}.tar.gz`;
    console.log(`Downloading Tectonic for macOS (${arch}) from ${url}...`);
    execSync(`curl -L "${url}" | tar -xz -C "${binDir}"`);
    execSync(`chmod +x "${binaryPath}"`);
    console.log(`Installed tectonic binary successfully.`);
  } else {
    console.error(`Unsupported OS for automatic setup: ${process.platform}. Please install tectonic manually.`);
  }
}

downloadBinary().catch(console.error);
