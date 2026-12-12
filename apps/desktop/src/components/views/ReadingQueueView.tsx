// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { EmptyState } from '@notebarn/ui';
import { ListOrdered } from 'lucide-react';
import { t } from '../../lib/i18n';

export function ReadingQueueView() {
  return (
    <div className="flex h-full w-full items-center justify-center p-8">
      <EmptyState
        icon={<ListOrdered className="h-10 w-10 text-accent" />}
        title={t('empty.reading_queue_title')}
        description={t('empty.reading_queue_desc')}
        className="max-w-md"
      />
    </div>
  );
}
