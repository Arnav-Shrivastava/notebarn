// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  Canvas,
  CreateWorkspaceInput,
  Database as DatabaseRecord,
  Page,
  Workspace,
} from '@notebarn/core';
import { Divider, SidebarItem } from '@notebarn/ui';
import type { LucideIcon } from 'lucide-react';
import {
  BookOpen,
  CalendarDays,
  CopyCheck,
  Database,
  FolderKanban,
  GraduationCap,
  Highlighter,
  Inbox,
  LayoutTemplate,
  ListOrdered,
  Network,
  Plus,
  Rss,
  Search,
  Settings,
  SquareCheck,
  Trash2,
} from 'lucide-react';
import type * as React from 'react';
import { todayDay } from '../../lib/database/dates';
import { t } from '../../lib/i18n';
import { CanvasList } from './CanvasList';
import { DailyNotesCalendar } from './DailyNotesCalendar';
import { DatabaseItem } from './DatabaseItem';
import { FavoritesList } from './FavoritesList';
import { PageTree } from './PageTree';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';

interface SidebarProps {
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  onSelectWorkspace: (ws: Workspace) => void;
  onCreateWorkspace: (input: CreateWorkspaceInput) => Promise<void>;
  pages: Page[];
  activePageId: string | null;
  activeView:
    | 'page'
    | 'library'
    | 'reading-queue'
    | 'highlights'
    | 'duplicates'
    | 'search'
    | 'graph'
    | 'study'
    | 'inbox'
    | 'feed'
    | 'database';
  /** Captures waiting in the Inbox. */
  inboxCount: number;
  /** Papers in the Feed that nobody has looked at yet. */
  feedCount: number;
  databases: DatabaseRecord[];
  activeDatabaseId: string | null;
  onOpenDatabase: (database: DatabaseRecord) => void;
  onCreateDatabase: () => void;
  activeCanvasId: string | null;
  onOpenCanvas: (canvas: Canvas) => void;
  onCreateCanvas: () => void;
  onDeleteCanvas: (canvas: Canvas) => void;
  onCanvasError: (message: string) => void;
  onSelectPage: (page: Page) => void;
  onSelectView: (
    view:
      | 'library'
      | 'reading-queue'
      | 'highlights'
      | 'duplicates'
      | 'search'
      | 'graph'
      | 'study'
      | 'inbox'
      | 'feed',
  ) => void;
  onOpenInNewTab: (page: Page) => void;
  onCreatePage: (parentPageId?: string | null) => void;
  onRenamePage: (pageId: string, newTitle: string) => void;
  onDeletePage: (page: Page) => void;
  onDeleteDatabase: (database: DatabaseRecord) => void;
  onToggleFavorite: (page: Page) => void;
  onUpdatePageHierarchy: (pageId: string, parentPageId: string | null, position: number) => void;
  /** Opens the daily note of a day (`YYYY-MM-DD`), creating it the first time. */
  onOpenDailyNote: (day: string) => void;
  /** Opens the template gallery. */
  onOpenTemplates: () => void;
  onOpenSearch: () => void;
  onOpenTrash: () => void;
  onOpenSettings: () => void;
}

/**
 * The icon of a database. Built-in databases name a Lucide icon ("book-open"); others hold an
 * emoji. Showing the name as text would print "folder-kanban" in the sidebar.
 */
function databaseIcon(icon: string | null): React.ReactNode {
  const NAMED: Record<string, LucideIcon> = {
    'book-open': BookOpen,
    'folder-kanban': FolderKanban,
    'check-square': SquareCheck,
  };
  if (icon && NAMED[icon]) {
    const Named = NAMED[icon];
    return <Named className="h-3.5 w-3.5 text-text-tertiary" />;
  }
  // A name we have no icon for (letters and dashes only) is not something to print.
  if (icon && !/^[a-z0-9-]+$/.test(icon)) return <span className="text-xs">{icon}</span>;
  return <Database className="h-3.5 w-3.5 text-text-tertiary" />;
}

export function Sidebar({
  workspaces,
  activeWorkspace,
  onSelectWorkspace,
  onCreateWorkspace,
  pages,
  activePageId,
  activeView,
  inboxCount,
  feedCount,
  databases,
  activeDatabaseId,
  onOpenDatabase,
  onCreateDatabase,
  activeCanvasId,
  onOpenCanvas,
  onCreateCanvas,
  onDeleteCanvas,
  onCanvasError,
  onSelectPage,
  onSelectView,
  onOpenInNewTab,
  onCreatePage,
  onRenamePage,
  onDeletePage,
  onDeleteDatabase,
  onToggleFavorite,
  onUpdatePageHierarchy,
  onOpenDailyNote,
  onOpenTemplates,
  onOpenSearch: _onOpenSearch,
  onOpenTrash,
  onOpenSettings,
}: SidebarProps) {
  return (
    <div className="flex h-full w-full flex-col justify-between overflow-hidden text-sm">
      {/* Top section: Workspace switcher & Quick navigation */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden">
        <div className="p-2 border-b border-border">
          <WorkspaceSwitcher
            workspaces={workspaces}
            activeWorkspace={activeWorkspace}
            onSelectWorkspace={onSelectWorkspace}
            onCreateWorkspace={onCreateWorkspace}
            onOpenSettings={onOpenSettings}
          />
        </div>

        {/* Quick Nav: its items are tree items, so they sit in a tree */}
        <div
          className="px-2 py-1.5 space-y-0.5"
          role="tree"
          aria-label={t('sidebar.workspace_views')}
        >
          <SidebarItem
            icon={<Search className="h-3.5 w-3.5 text-text-tertiary" />}
            label={t('sidebar.search')}
            active={activeView === 'search'}
            badge={
              <kbd className="rounded bg-sidebar px-1 py-0.5 font-mono text-[9px] text-text-tertiary border border-border">
                Ctrl+K
              </kbd>
            }
            onClick={() => {
              onSelectView('search');
            }}
          />

          {activeWorkspace ? (
            <SidebarItem
              icon={<CalendarDays className="h-3.5 w-3.5 text-text-tertiary" />}
              label={t('sidebar.today')}
              onClick={() => onOpenDailyNote(todayDay())}
              badge={
                // The calendar is a button inside this row; keep its clicks and keys to itself.
                <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  <DailyNotesCalendar
                    workspaceId={activeWorkspace.id}
                    onOpenDay={onOpenDailyNote}
                  />
                </span>
              }
            />
          ) : null}

          <SidebarItem
            icon={<LayoutTemplate className="h-3.5 w-3.5 text-text-tertiary" />}
            label={t('sidebar.templates')}
            onClick={onOpenTemplates}
          />

          <SidebarItem
            icon={<Inbox className="h-3.5 w-3.5 text-text-tertiary" />}
            label={t('sidebar.inbox')}
            active={activeView === 'inbox'}
            badge={
              inboxCount > 0 ? (
                <span
                  data-testid="inbox-count"
                  className="rounded-full bg-sidebar px-1.5 text-[10px] text-text-secondary border border-border"
                >
                  {inboxCount}
                </span>
              ) : undefined
            }
            onClick={() => onSelectView('inbox')}
          />

          <SidebarItem
            icon={<Rss className="h-3.5 w-3.5 text-text-tertiary" />}
            label={feedCount > 0 ? t('sidebar.feed_new', { count: feedCount }) : t('sidebar.feed')}
            active={activeView === 'feed'}
            onClick={() => onSelectView('feed')}
          />

          <SidebarItem
            icon={<BookOpen className="h-3.5 w-3.5 text-text-tertiary" />}
            label={t('sidebar.library')}
            data-tour="library-nav"
            active={activeView === 'library'}
            onClick={() => onSelectView('library')}
          />

          <SidebarItem
            icon={<ListOrdered className="h-3.5 w-3.5 text-text-tertiary" />}
            label={t('sidebar.reading_queue')}
            active={activeView === 'reading-queue'}
            onClick={() => onSelectView('reading-queue')}
          />

          <SidebarItem
            icon={<Highlighter className="h-3.5 w-3.5 text-text-tertiary" />}
            label={t('sidebar.highlights')}
            active={activeView === 'highlights'}
            onClick={() => onSelectView('highlights')}
          />

          <SidebarItem
            icon={<CopyCheck className="h-3.5 w-3.5 text-text-tertiary" />}
            label={t('sidebar.duplicates')}
            active={activeView === 'duplicates'}
            onClick={() => onSelectView('duplicates')}
          />

          <SidebarItem
            icon={<Network className="h-3.5 w-3.5 text-text-tertiary" />}
            label={t('sidebar.graph')}
            active={activeView === 'graph'}
            onClick={() => onSelectView('graph')}
          />

          <SidebarItem
            icon={<GraduationCap className="h-3.5 w-3.5 text-text-tertiary" />}
            label={t('study.nav')}
            active={activeView === 'study'}
            onClick={() => onSelectView('study')}
          />
        </div>

        <Divider className="my-1 mx-2" />

        {/* Databases */}
        <div className="px-2 py-1" data-testid="sidebar-databases">
          <div className="flex items-center justify-between px-2 pb-0.5 text-[11px] font-medium uppercase tracking-wide text-text-tertiary">
            <span>{t('sidebar.databases')}</span>
            <button
              type="button"
              aria-label={t('sidebar.new_database')}
              className="rounded p-0.5 hover:bg-hover"
              onClick={onCreateDatabase}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div role="tree" aria-label={t('sidebar.databases_2')}>
            {databases.map((database) => (
              <DatabaseItem
                key={database.id}
                database={database}
                icon={databaseIcon(database.icon)}
                active={activeView === 'database' && activeDatabaseId === database.id}
                onOpen={() => onOpenDatabase(database)}
                onDelete={() => onDeleteDatabase(database)}
              />
            ))}
          </div>
        </div>

        <Divider className="my-1 mx-2" />

        <CanvasList
          activeCanvasId={activeCanvasId}
          onOpenCanvas={onOpenCanvas}
          onCreateCanvas={onCreateCanvas}
          onDeleteCanvas={onDeleteCanvas}
          onError={onCanvasError}
        />

        <Divider className="my-1 mx-2" />

        {/* Favorites Section */}
        <FavoritesList pages={pages} activePageId={activePageId} onSelectPage={onSelectPage} />

        {/* Pages Tree */}
        <PageTree
          pages={pages}
          activePageId={activePageId}
          onSelectPage={onSelectPage}
          onOpenInNewTab={onOpenInNewTab}
          onCreatePage={onCreatePage}
          onRenamePage={onRenamePage}
          onDeletePage={onDeletePage}
          onToggleFavorite={onToggleFavorite}
          onUpdatePageHierarchy={onUpdatePageHierarchy}
        />
      </div>

      {/* Bottom Footer Section: Trash & Settings */}
      <div
        className="border-t border-border p-2 space-y-0.5 shrink-0 bg-sidebar"
        role="tree"
        aria-label={t('sidebar.trash_and_settings')}
      >
        <SidebarItem
          icon={<Trash2 className="h-3.5 w-3.5 text-text-tertiary" />}
          label={t('sidebar.trash')}
          onClick={onOpenTrash}
        />

        <SidebarItem
          icon={<Settings className="h-3.5 w-3.5 text-text-tertiary" />}
          label={t('sidebar.settings')}
          data-tour="open-settings"
          onClick={onOpenSettings}
        />
      </div>
    </div>
  );
}
