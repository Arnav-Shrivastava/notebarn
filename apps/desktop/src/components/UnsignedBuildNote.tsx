// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { t } from '../lib/i18n';

const INSTALL_URL = 'https://github.com/Arnav-Shrivastava/notebarn/blob/main/INSTALL.md';

/** Said on the first-run screen and in About: release builds are not code-signed. */
export function UnsignedBuildNote() {
  return (
    <p className="text-sm text-text-secondary" data-testid="unsigned-build-note">
      {t('unsigned.note')} {/* The app's link guard opens it in the person's own browser. */}
      <a className="text-text-primary underline underline-offset-2" href={INSTALL_URL}>
        {t('unsigned.link')}
      </a>
    </p>
  );
}
