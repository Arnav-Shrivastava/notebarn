// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  BrandMark,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  cn,
  IconButton,
  LayoutGrid,
} from '@notebarn/ui';
import {
  BookOpen,
  CopyCheck,
  Database,
  FileText,
  GraduationCap,
  Highlighter,
  Inbox,
  ListOrdered,
  Network,
  Plus,
  Rss,
  Search,
  X,
} from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';

export interface TabData {
  id: string;
  type:
    | 'page'
    | 'library'
    | 'reading-queue'
    | 'pdf'
    | 'highlights'
    | 'duplicates'
    | 'search'
    | 'graph'
    | 'study'
    | 'inbox'
    | 'feed'
    | 'database'
    | 'canvas';
  pageId?: string;
  databaseId?: string;
  canvasId?: string;
  attachmentId?: string;
  referenceId?: string;
  initialPage?: number;
  initialAnnotationId?: string;
  /** Words to mark on the page the reader opens at. */
  initialQuote?: string;
  searchQuery?: string;
  /** A table or graph of some canvas items: where it came from and what it shows. */
  canvasSelection?: { canvasId: string; canvasName: string; itemIds: string[] };
  title: string;
  icon?: string | null;
}

interface TabBarProps {
  tabs: TabData[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  /** Opens the list of what to show beside this tab. */
  onOpenBeside?: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onNewTab: () => void;
  onReorderTabs: (sourceIndex: number, targetIndex: number) => void;
  platform: 'macos' | 'windows' | 'linux';
}

/** Left and right arrows move to the neighbouring tab, Home and End to the first and last. */
function focusSibling(e: React.KeyboardEvent<HTMLElement>) {
  const tabs = [
    ...(e.currentTarget
      .closest('[role="tablist"]')
      ?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []),
  ];
  const at = tabs.indexOf(e.currentTarget);
  const to = {
    ArrowLeft: (at - 1 + tabs.length) % tabs.length,
    ArrowRight: (at + 1) % tabs.length,
    Home: 0,
    End: tabs.length - 1,
  }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  tabs[to]?.focus();
}

export function TabBar({
  tabs,
  activeTabId,
  onSelectTab,
  onOpenBeside,
  onCloseTab,
  onNewTab,
  onReorderTabs,
  platform,
}: TabBarProps) {
  const [draggedTabIndex, setDraggedTabIndex] = React.useState<number | null>(null);

  const getTabIcon = (tab: TabData) => {
    if (tab.icon) {
      return <span className="text-xs">{tab.icon}</span>;
    }
    switch (tab.type) {
      case 'library':
        return <BookOpen className="h-3.5 w-3.5 text-text-tertiary" />;
      case 'reading-queue':
        return <ListOrdered className="h-3.5 w-3.5 text-text-tertiary" />;
      case 'highlights':
        return <Highlighter className="h-3.5 w-3.5 text-text-tertiary" />;
      case 'duplicates':
        return <CopyCheck className="h-3.5 w-3.5 text-text-tertiary" />;
      case 'graph':
        return <Network className="h-3.5 w-3.5 text-text-tertiary" />;
      case 'study':
        return <GraduationCap className="h-3.5 w-3.5 text-text-tertiary" />;
      case 'inbox':
        return <Inbox className="h-3.5 w-3.5 text-text-tertiary" />;
      case 'feed':
        return <Rss className="h-3.5 w-3.5 text-text-tertiary" />;
      case 'database':
        return <Database className="h-3.5 w-3.5 text-text-tertiary" />;
      case 'canvas':
        return <LayoutGrid className="h-3.5 w-3.5 text-text-tertiary" />;
      case 'search':
        return <Search className="h-3.5 w-3.5 text-accent" />;
      case 'pdf':
        return <FileText className="h-3.5 w-3.5 text-accent" />;
      default:
        return <FileText className="h-3.5 w-3.5 text-text-tertiary" />;
    }
  };

  return (
    <div
      data-tauri-drag-region
      className="flex h-10 w-full shrink-0 items-center border-b border-border bg-sidebar select-none overflow-x-auto overflow-y-hidden"
    >
      {/* macOS window control offset */}
      {platform === 'macos' && <div className="w-[72px] shrink-0" aria-hidden="true" />}

      {/* Brand mark on left */}
      <div className="flex items-center gap-1.5 pl-3 pr-2 shrink-0">
        <BrandMark size={14} className="text-accent" />
      </div>

      {/* Tabs list */}
      <div className="flex h-full items-center gap-1 overflow-x-auto min-w-0 pr-2">
        <div
          role="tablist"
          aria-label={t('tabBar.open_tabs')}
          className="flex h-full items-center gap-1"
        >
          {tabs.map((tab, index) => {
            const isActive = tab.id === activeTabId;

            return (
              <ContextMenu key={tab.id}>
                <ContextMenuTrigger asChild>
                  <div
                    role="tab"
                    aria-selected={isActive}
                    aria-keyshortcuts={tabs.length > 1 ? 'Delete' : undefined}
                    tabIndex={isActive ? 0 : -1}
                    draggable
                    onDragStart={(e) => {
                      setDraggedTabIndex(index);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedTabIndex !== null && draggedTabIndex !== index) {
                        onReorderTabs(draggedTabIndex, index);
                      }
                      setDraggedTabIndex(null);
                    }}
                    onClick={() => onSelectTab(tab.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectTab(tab.id);
                      } else if (e.key === 'Delete' && tabs.length > 1) {
                        e.preventDefault();
                        onCloseTab(tab.id);
                      } else {
                        focusSibling(e);
                      }
                    }}
                    onMouseDown={(e) => {
                      // Middle click closes the tab
                      if (e.button === 1) {
                        e.preventDefault();
                        onCloseTab(tab.id);
                      }
                    }}
                    className={cn(
                      'group relative flex h-8 max-w-[180px] min-w-[100px] cursor-pointer items-center justify-between rounded-t px-2.5 text-xs transition-colors duration-fast',
                      isActive
                        ? 'bg-page font-medium text-text-primary border-t border-x border-border shadow-sm'
                        : 'text-text-secondary hover:bg-hover hover:text-text-primary',
                    )}
                  >
                    <div className="flex items-center gap-1.5 truncate mr-1">
                      {getTabIcon(tab)}
                      <span className="truncate">{tab.title || t('page.untitled')}</span>
                    </div>

                    {tabs.length > 1 && (
                      <span
                        aria-hidden="true"
                        data-testid="tab-close"
                        title={t('topbar.close_tab')}
                        onClick={(e) => {
                          e.stopPropagation();
                          onCloseTab(tab.id);
                        }}
                        className="-mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-tertiary opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 hover:bg-hover hover:text-text-primary transition-opacity"
                      >
                        <X className="h-3 w-3" />
                      </span>
                    )}
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent className="w-48">
                  {onOpenBeside ? (
                    <ContextMenuItem
                      onSelect={() => onOpenBeside(tab.id)}
                      data-testid="tab-open-beside"
                    >
                      {t('beside.open')}
                    </ContextMenuItem>
                  ) : null}
                  {tabs.length > 1 ? (
                    <ContextMenuItem onSelect={() => onCloseTab(tab.id)}>
                      {t('topbar.close_tab')}
                    </ContextMenuItem>
                  ) : null}
                </ContextMenuContent>
              </ContextMenu>
            );
          })}
        </div>

        {/* New Tab Button */}
        <IconButton
          icon={<Plus className="h-3.5 w-3.5" />}
          aria-label={t('topbar.new_tab')}
          size="sm"
          variant="ghost"
          onClick={onNewTab}
          className="shrink-0 text-text-tertiary hover:text-text-primary"
        />
      </div>
    </div>
  );
}
