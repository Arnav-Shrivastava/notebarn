// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { BrandMark } from '../components/brand-mark';
import * as Icons from '../icons';

export const BrandAndIcons = () => {
  const iconList = [
    { name: 'BookOpen (Book)', component: <Icons.BookOpen className="h-5 w-5" /> },
    { name: 'FileText (Paper)', component: <Icons.FileText className="h-5 w-5" /> },
    { name: 'GraduationCap (Thesis)', component: <Icons.GraduationCap className="h-5 w-5" /> },
    { name: 'Database (Dataset)', component: <Icons.Database className="h-5 w-5" /> },
    { name: 'LayoutGrid (Canvas)', component: <Icons.LayoutGrid className="h-5 w-5" /> },
    { name: 'Layers (Database)', component: <Icons.Layers className="h-5 w-5" /> },
    { name: 'Search', component: <Icons.Search className="h-5 w-5" /> },
    { name: 'Settings', component: <Icons.Settings className="h-5 w-5" /> },
    { name: 'Sparkles', component: <Icons.Sparkles className="h-5 w-5" /> },
    { name: 'Check', component: <Icons.Check className="h-5 w-5" /> },
    { name: 'X', component: <Icons.X className="h-5 w-5" /> },
    { name: 'Plus', component: <Icons.Plus className="h-5 w-5" /> },
  ];

  return (
    <div className="flex flex-col gap-8 max-w-xl">
      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          NoteBarn Brand Mark (Barn silhouette from folded page)
        </h3>
        <div className="flex items-center gap-6 p-4 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-elevated)]">
          <div className="flex items-center gap-2">
            <BrandMark size={16} />
            <span className="text-xs text-[var(--text-secondary)]">16px UI size</span>
          </div>
          <div className="flex items-center gap-2">
            <BrandMark size={24} />
            <span className="text-xs text-[var(--text-secondary)]">24px</span>
          </div>
          <div className="flex items-center gap-2">
            <BrandMark size={36} />
            <span className="text-xs text-[var(--text-secondary)]">36px</span>
          </div>
          <div className="flex items-center gap-2">
            <BrandMark size={48} />
            <span className="text-xs text-[var(--text-secondary)]">48px Large</span>
          </div>
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          Curated Lucide Icons (stroke 1.75)
        </h3>
        <div className="grid grid-cols-3 gap-3">
          {iconList.map((item) => (
            <div
              key={item.name}
              className="flex items-center gap-2.5 p-2 rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-page)] text-xs text-[var(--text-primary)]"
            >
              <span className="text-[var(--text-secondary)]">{item.component}</span>
              <span className="truncate">{item.name}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
