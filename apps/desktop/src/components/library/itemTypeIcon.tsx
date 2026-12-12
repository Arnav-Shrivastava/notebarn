// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Book,
  Code2,
  FileSpreadsheet,
  FileText,
  Globe,
  Mic,
  ShieldAlert,
  Video,
} from 'lucide-react';

/** The small icon that tells the kinds of reference apart. */
export function getItemTypeIcon(itemType: string) {
  const iconClass = 'h-3.5 w-3.5 shrink-0 opacity-70';
  switch (itemType) {
    case 'book':
    case 'bookChapter':
      return <Book className={iconClass} />;
    case 'preprint':
      return <FileText className={`${iconClass} text-[var(--warning)]`} />;
    case 'conferencePaper':
      return <FileText className={`${iconClass} text-[var(--info)]`} />;
    case 'dataset':
      return <FileSpreadsheet className={iconClass} />;
    case 'webpage':
      return <Globe className={iconClass} />;
    case 'video':
      return <Video className={iconClass} />;
    case 'podcast':
      return <Mic className={iconClass} />;
    case 'software':
      return <Code2 className={iconClass} />;
    case 'patent':
      return <ShieldAlert className={iconClass} />;
    default:
      return <FileText className={iconClass} />;
  }
}
