// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CreateWorkspaceInput, Workspace } from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
} from '@notebarn/ui';
import { Check, ChevronDown, Plus, Settings } from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';

interface WorkspaceSwitcherProps {
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  onSelectWorkspace: (ws: Workspace) => void;
  onCreateWorkspace: (input: CreateWorkspaceInput) => Promise<void>;
  onOpenSettings: () => void;
}

export function WorkspaceSwitcher({
  workspaces,
  activeWorkspace,
  onSelectWorkspace,
  onCreateWorkspace,
  onOpenSettings,
}: WorkspaceSwitcherProps) {
  const [isDialogOpen, setIsDialogOpen] = React.useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = React.useState('');
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWorkspaceName.trim()) return;

    setIsSubmitting(true);
    try {
      await onCreateWorkspace({
        name: newWorkspaceName.trim(),
        slug: null,
        icon: '📁',
        description: null,
      });
      setNewWorkspaceName('');
      setIsDialogOpen(false);
    } catch (err) {
      console.error('Failed to create workspace:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center justify-between rounded px-3 py-2 text-left text-sm font-semibold text-text-primary hover:bg-hover transition-colors"
            aria-label={`${activeWorkspace?.name || t('sidebar.workspaces')}: ${t('sidebar.switch_workspace')}`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-accent/10 text-xs text-accent font-bold">
                {activeWorkspace?.icon ||
                  (activeWorkspace?.name ? activeWorkspace.name.charAt(0).toUpperCase() : 'N')}
              </span>
              <span className="truncate">{activeWorkspace?.name || t('sidebar.workspaces')}</span>
            </div>
            <ChevronDown className="h-4 w-4 shrink-0 text-text-tertiary" />
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="start" className="w-56">
          <div className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-tertiary">
            {t('sidebar.workspaces')}
          </div>
          {workspaces.map((ws) => (
            <DropdownMenuItem
              key={ws.id}
              onClick={() => onSelectWorkspace(ws)}
              className="flex items-center justify-between cursor-pointer"
            >
              <div className="flex items-center gap-2 truncate">
                <span className="text-xs">{ws.icon || '📁'}</span>
                <span className="truncate">{ws.name}</span>
              </div>
              {activeWorkspace?.id === ws.id && (
                <Check className="h-3.5 w-3.5 text-accent shrink-0" />
              )}
            </DropdownMenuItem>
          ))}

          <DropdownMenuSeparator />

          <DropdownMenuItem
            onClick={() => setIsDialogOpen(true)}
            className="flex items-center gap-2 cursor-pointer text-text-secondary hover:text-text-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('sidebar.create_workspace')}</span>
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={onOpenSettings}
            className="flex items-center gap-2 cursor-pointer text-text-secondary hover:text-text-primary"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>{t('sidebar.settings')}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Dialog for creating a new workspace */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <form onSubmit={handleCreate}>
            <DialogHeader>
              <DialogTitle>{t('sidebar.create_workspace')}</DialogTitle>
              <DialogDescription>
                {t('workspaceSwitcher.create_a_separate_workspace_with_its')}
              </DialogDescription>
            </DialogHeader>

            <div className="py-4">
              <label
                htmlFor="workspace-name-input"
                className="block text-xs font-medium text-text-secondary mb-1"
              >
                {t('workspaceSwitcher.workspace_name')}
              </label>
              <Input
                id="workspace-name-input"
                autoFocus
                placeholder={t('workspaceSwitcher.e_g_thesis_research_physics_101')}
                value={newWorkspaceName}
                onChange={(e) => setNewWorkspaceName(e.target.value)}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setIsDialogOpen(false)}>
                {t('action.cancel')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={!newWorkspaceName.trim() || isSubmitting}
              >
                {t('action.create')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
