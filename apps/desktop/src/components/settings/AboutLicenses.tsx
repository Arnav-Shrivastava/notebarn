// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button } from '@notebarn/ui';
import * as React from 'react';
import { openExternalLink } from '../../lib/externalLinks';
import { t } from '../../lib/i18n';

const SOURCE_URL = 'https://github.com/Arnav-Shrivastava/notebarn';

/** The two files the installers carry. Loaded only when asked for: the second is large. */
const DOCUMENTS = {
  license: () => import('../../../../../LICENSE?raw'),
  thirdParty: () => import('../../../../../THIRD_PARTY_LICENSES?raw'),
};

type DocumentName = keyof typeof DOCUMENTS;

/** Settings, About: Notebarn's own licence and those of everything it includes. */
export function AboutLicenses() {
  const [open, setOpen] = React.useState<DocumentName | null>(null);
  const [text, setText] = React.useState('');

  React.useEffect(() => {
    if (!open) return;
    let current = true;
    setText(t('aboutLicenses.loading'));
    DOCUMENTS[open]()
      .then((module) => current && setText(module.default))
      .catch((error) => {
        console.error('Could not read the license file:', error);
        if (current) setText(t('aboutLicenses.could_not_load'));
      });
    return () => {
      current = false;
    };
  }, [open]);

  const choices: { name: DocumentName; label: string }[] = [
    { name: 'license', label: t('aboutLicenses.notebarn_license') },
    { name: 'thirdParty', label: t('aboutLicenses.third_party_licenses') },
  ];

  return (
    <section className="space-y-3" aria-labelledby="about-licenses-heading">
      <h4 id="about-licenses-heading" className="text-sm font-semibold text-text-primary">
        {t('aboutLicenses.licenses')}
      </h4>
      <p className="text-xs text-text-secondary">{t('settings.about_license')}</p>

      <div className="flex flex-wrap gap-2">
        {choices.map(({ name, label }) => (
          <Button
            key={name}
            size="sm"
            variant="secondary"
            className="text-xs"
            aria-pressed={open === name}
            onClick={() => setOpen(open === name ? null : name)}
          >
            {label}
          </Button>
        ))}
        <Button
          size="sm"
          variant="secondary"
          className="text-xs"
          onClick={() => openExternalLink(SOURCE_URL)}
        >
          {t('aboutLicenses.open_the_source_code')}
        </Button>
      </div>

      {open && (
        <pre
          // Focusable so that the text can be scrolled with the keyboard.
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region needs focus
          tabIndex={0}
          role="region"
          aria-label={choices.find((choice) => choice.name === open)?.label}
          data-testid="license-text"
          className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-sidebar p-3 font-mono text-[11px] text-text-secondary"
        >
          {text}
        </pre>
      )}
    </section>
  );
}
