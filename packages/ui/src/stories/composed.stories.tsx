// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import {
  BookOpen,
  Calendar,
  Database,
  FileText,
  Folder,
  GraduationCap,
  LayoutGrid,
  MoreHorizontal,
  Plus,
  Sparkles,
  Tag as TagIcon,
  Trash2,
} from 'lucide-react';
import * as React from 'react';
import { Badge } from '../components/badge';
import { Breadcrumbs } from '../components/breadcrumbs';
import { Button } from '../components/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '../components/command-palette';
import { EmptyState } from '../components/empty-state';
import { IconButton } from '../components/icon-button';
import { PropertyRow } from '../components/property-row';
import { SidebarItem } from '../components/sidebar-item';

export const ComposedComponents = () => {
  const [expanded, setExpanded] = React.useState(true);

  return (
    <div className="flex flex-col gap-10 max-w-xl">
      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">Breadcrumbs</h3>
        <Breadcrumbs
          items={[
            { label: 'Workspace', icon: <Folder className="h-3.5 w-3.5" /> },
            { label: 'Machine Learning', icon: <Database className="h-3.5 w-3.5" /> },
            { label: 'Attention Is All You Need', icon: <FileText className="h-3.5 w-3.5" /> },
          ]}
        />
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          Sidebar Tree Navigation
        </h3>
        <div className="w-64 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg-sidebar)] p-2">
          <SidebarItem
            level={0}
            icon={<Folder className="h-4 w-4" />}
            label="Research Papers"
            hasChildren
            expanded={expanded}
            onToggleExpand={() => setExpanded(!expanded)}
            actions={
              <IconButton
                size="sm"
                aria-label="New subpage"
                icon={<Plus className="h-3.5 w-3.5" />}
              />
            }
          />
          {expanded && (
            <>
              <SidebarItem
                level={1}
                active
                icon={<FileText className="h-4 w-4" />}
                label="Attention Is All You Need"
                badge={
                  <Badge color="green" size="sm">
                    PDF
                  </Badge>
                }
                actions={
                  <IconButton
                    size="sm"
                    aria-label="Item options"
                    icon={<MoreHorizontal className="h-3.5 w-3.5" />}
                  />
                }
              />
              <SidebarItem
                level={1}
                icon={<BookOpen className="h-4 w-4" />}
                label="Deep Learning Book"
              />
              <SidebarItem
                level={1}
                icon={<GraduationCap className="h-4 w-4" />}
                label="PhD Thesis Notes"
              />
            </>
          )}
          <SidebarItem
            level={0}
            icon={<LayoutGrid className="h-4 w-4" />}
            label="Synthesis Canvas"
          />
          <SidebarItem level={0} icon={<Trash2 className="h-4 w-4" />} label="Trash" />
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          Property Rows (Notion-style Metadata)
        </h3>
        <div className="border border-[var(--border)] rounded-[var(--r-md)] p-2 bg-[var(--bg-page)]">
          <PropertyRow icon={<FileText />} label="Type" value="Conference Article" />
          <PropertyRow icon={<TagIcon />} label="Tags">
            <div className="flex gap-1.5 flex-wrap">
              <Badge color="blue" size="sm">
                Transformers
              </Badge>
              <Badge color="yellow" size="sm">
                Deep Learning
              </Badge>
            </div>
          </PropertyRow>
          <PropertyRow icon={<Calendar />} label="Year" value="2017" />
          <PropertyRow icon={<Sparkles />} label="DOI" value="10.48550/arXiv.1706.03762" />
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          Command Palette (cmdk Shell)
        </h3>
        <div className="border border-[var(--border)] rounded-[var(--r-lg)] bg-[var(--bg-elevated)] shadow-[var(--shadow-modal)] overflow-hidden">
          <Command>
            <CommandInput placeholder="Type a command or search library..." />
            <CommandList>
              <CommandEmpty>No matching actions found.</CommandEmpty>
              <CommandGroup heading="Actions">
                <CommandItem>
                  <Plus className="mr-2 h-4 w-4" />
                  <span>Create new page</span>
                  <CommandShortcut>Cmd+N</CommandShortcut>
                </CommandItem>
                <CommandItem>
                  <FileText className="mr-2 h-4 w-4" />
                  <span>Import PDF or BibTeX</span>
                  <CommandShortcut>Cmd+I</CommandShortcut>
                </CommandItem>
                <CommandItem>
                  <LayoutGrid className="mr-2 h-4 w-4" />
                  <span>Open Synthesis Canvas</span>
                  <CommandShortcut>Cmd+Shift+C</CommandShortcut>
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">Empty State</h3>
        <div className="border border-[var(--border)] rounded-[var(--r-md)] bg-[var(--bg-page)]">
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title="Your library is empty"
            description="Drag and drop PDF papers or BibTeX files here to start reading and annotating."
            action={<Button variant="primary">Add first paper</Button>}
          />
        </div>
      </div>
    </div>
  );
};
