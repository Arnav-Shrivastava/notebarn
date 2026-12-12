// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@notebarn/ui';
import * as React from 'react';
import { categoryText } from '../../lib/categoryText';
import { t } from '../../lib/i18n';
import { PAGE_TEMPLATES, type PageTemplate } from '../../lib/templates/templates';

interface TemplateGalleryProps {
  isOpen: boolean;
  onClose: () => void;
  /** Makes the page. Resolves when it is ready; rejects with a message for the person. */
  onUseTemplate: (template: PageTemplate) => Promise<void>;
}

/** Templates for common research work. Each makes a new page you can change freely. */
export function TemplateGallery({ isOpen, onClose, onUseTemplate }: TemplateGalleryProps) {
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (isOpen) setError(null);
  }, [isOpen]);

  const use = async (template: PageTemplate) => {
    setBusyId(template.id);
    setError(null);
    try {
      await onUseTemplate(template);
      onClose();
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : t('templateGallery.could_not_create_the_page_nothing'),
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl" data-testid="template-gallery">
        <DialogHeader>
          <DialogTitle>{t('templateGallery.new_page_from_a_template')}</DialogTitle>
          <DialogDescription>
            {t('templateGallery.pick_a_starting_point_the_page')}
          </DialogDescription>
        </DialogHeader>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {PAGE_TEMPLATES.map((template) => (
            <li
              key={template.id}
              data-template={template.id}
              className="flex flex-col rounded-md border border-border p-3"
            >
              <div className="mb-1 flex items-center gap-2">
                <span aria-hidden="true">{template.icon}</span>
                <h3 className="text-sm font-semibold text-text-primary">{template.name}</h3>
              </div>
              <p className="mb-3 flex-1 text-xs text-text-secondary">{template.description}</p>
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-text-tertiary">
                  {categoryText(template.kind)}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busyId !== null}
                  onClick={() => void use(template)}
                  aria-label={t('templateGallery.use_template_2', { name: template.name })}
                >
                  {busyId === template.id
                    ? t('templateGallery.creating')
                    : t('templateGallery.use_template')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {error ? (
          <p role="alert" className="text-sm text-[var(--danger)]">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
