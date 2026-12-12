// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { type BreadcrumbItem, Breadcrumbs, IconButton, TooltipProvider } from '@notebarn/ui';
import {
  ArrowLeft,
  ArrowRight,
  HelpCircle,
  Moon,
  PanelLeft,
  PanelRight,
  Search,
  Settings as SettingsIcon,
  Star,
  Sun,
} from 'lucide-react';
import { t } from '../../lib/i18n';
import { NotificationBell } from '../notifications/NotificationBell';

interface TopBarProps {
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  breadcrumbItems: BreadcrumbItem[];
  onOpenSearch: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  peekOpen: boolean;
  onTogglePeek: () => void;
  theme: 'light' | 'dark' | 'system';
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  workspaceId?: string;
  onOpenReference?: (referenceId: string) => void;
  onOpenPage?: (pageId: string, referenceId?: string) => void;
}

export function TopBar({
  sidebarCollapsed,
  onToggleSidebar,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  breadcrumbItems,
  onOpenSearch,
  isFavorite = false,
  onToggleFavorite,
  peekOpen,
  onTogglePeek,
  theme,
  onToggleTheme,
  onOpenSettings,
  onOpenHelp,
  workspaceId,
  onOpenReference,
  onOpenPage,
}: TopBarProps) {
  return (
    <TooltipProvider delayDuration={400}>
      <header
        className="flex h-11 w-full shrink-0 items-center justify-between border-b border-border bg-page px-3 select-none"
        data-tauri-drag-region
      >
        {/* Left: Navigation & Breadcrumbs */}
        <div className="flex items-center gap-1.5 min-w-0">
          <IconButton
            icon={<PanelLeft className="h-4 w-4" />}
            aria-label={sidebarCollapsed ? t('sidebar.expand') : t('sidebar.collapse')}
            size="sm"
            variant="ghost"
            onClick={onToggleSidebar}
          />

          <div className="flex items-center gap-0.5 ml-0.5 mr-2">
            <IconButton
              icon={<ArrowLeft className="h-3.5 w-3.5" />}
              aria-label={t('topbar.back')}
              size="sm"
              variant="ghost"
              disabled={!canGoBack}
              onClick={onGoBack}
            />
            <IconButton
              icon={<ArrowRight className="h-3.5 w-3.5" />}
              aria-label={t('topbar.forward')}
              size="sm"
              variant="ghost"
              disabled={!canGoForward}
              onClick={onGoForward}
            />
          </div>

          <div className="truncate">
            <Breadcrumbs items={breadcrumbItems} />
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1 shrink-0">
          {/* Quick Search */}
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex items-center gap-2 rounded px-2 py-1 text-xs text-text-tertiary hover:bg-hover hover:text-text-secondary transition-colors"
            title={t('topBar.search_ctrl_cmd_k')}
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('sidebar.search')}</span>
            <kbd className="hidden sm:inline rounded bg-sidebar px-1 py-0.5 font-mono text-[10px] text-text-secondary border border-border">
              Ctrl+K
            </kbd>
          </button>

          {/* Favorite toggle if on a page */}
          {onToggleFavorite && (
            <IconButton
              icon={
                <Star
                  className={`h-4 w-4 ${isFavorite ? 'fill-accent text-accent' : 'text-text-tertiary hover:text-text-primary'}`}
                />
              }
              aria-label={isFavorite ? t('page.unfavorite') : t('page.favorite')}
              size="sm"
              variant="ghost"
              onClick={onToggleFavorite}
            />
          )}

          {/* Peek Panel Toggle */}
          <IconButton
            icon={<PanelRight className={`h-4 w-4 ${peekOpen ? 'text-accent' : ''}`} />}
            aria-label={t('topbar.toggle_peek')}
            size="sm"
            variant="ghost"
            onClick={onTogglePeek}
          />

          {/* Theme Toggle */}
          <IconButton
            icon={theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            aria-label={t('topbar.toggle_theme')}
            size="sm"
            variant="ghost"
            onClick={onToggleTheme}
          />

          {/* Notifications */}
          {workspaceId && onOpenReference && onOpenPage ? (
            <NotificationBell
              workspaceId={workspaceId}
              onOpenReference={onOpenReference}
              onOpenPage={onOpenPage}
            />
          ) : null}

          {/* Help: the guide, the shortcuts and the tour, all of it offline */}
          <IconButton
            icon={<HelpCircle className="h-4 w-4" />}
            aria-label={t('help.open')}
            size="sm"
            variant="ghost"
            data-testid="help-button"
            onClick={onOpenHelp}
          />

          {/* Settings */}
          <IconButton
            icon={<SettingsIcon className="h-4 w-4" />}
            aria-label={t('settings.title')}
            size="sm"
            variant="ghost"
            onClick={onOpenSettings}
          />
        </div>
      </header>
    </TooltipProvider>
  );
}
