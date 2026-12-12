// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Database } from '@notebarn/core';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  IconButton,
  SidebarItem,
} from '@notebarn/ui';
import { MoreHorizontal, Trash2 } from 'lucide-react';
import type * as React from 'react';
import { t } from '../../lib/i18n';
import { openContextMenu } from './openContextMenu';

interface DatabaseItemProps {
  database: Database;
  icon: React.ReactNode;
  active: boolean;
  onOpen: () => void;
  onDelete: () => void;
}

/** One database in the sidebar. The built-in ones cannot be deleted, so they have no menu. */
export function DatabaseItem({ database, icon, active, onOpen, onDelete }: DatabaseItemProps) {
  const item = (
    <SidebarItem
      icon={icon}
      label={database.name}
      active={active}
      onClick={onOpen}
      actions={
        database.isBuiltin ? undefined : (
          <IconButton
            icon={<MoreHorizontal className="h-3 w-3" />}
            aria-label={`${t('sidebar.database_actions')}: ${database.name}`}
            aria-haspopup="menu"
            size="sm"
            variant="ghost"
            onClick={openContextMenu}
            onKeyDown={(e) => {
              // Enter and Space open this menu, not the database around it.
              if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
            }}
          />
        )
      }
    />
  );
  if (database.isBuiltin) return item;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div>{item}</div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextMenuItem
          onClick={onDelete}
          className="flex items-center gap-2 cursor-pointer text-danger focus:text-danger"
        >
          <Trash2 className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
          <span>{t('action.move_to_trash')}</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
