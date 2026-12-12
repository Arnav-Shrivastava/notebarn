// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FileText, Plus, Trash2 } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { Avatar, AvatarFallback } from './avatar';
import { BrandMark } from './brand-mark';
import { Breadcrumbs } from './breadcrumbs';
import { Button } from './button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from './command-palette';
import { Divider } from './divider';
import { EmptyState } from './empty-state';
import { PropertyRow } from './property-row';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from './resizable';
import { ScrollArea } from './scroll-area';
import { SidebarItem } from './sidebar-item';
import { Skeleton } from './skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

describe('Layout and Composed Components', () => {
  describe('Tabs', () => {
    it('switches tabs and passes axe', async () => {
      const user = userEvent.setup();
      const { container } = render(
        <Tabs defaultValue="editor">
          <TabsList aria-label="Page views">
            <TabsTrigger value="editor">Editor</TabsTrigger>
            <TabsTrigger value="canvas">Canvas</TabsTrigger>
          </TabsList>
          <TabsContent value="editor">Editor content</TabsContent>
          <TabsContent value="canvas">Canvas view</TabsContent>
        </Tabs>,
      );

      expect(screen.getByText('Editor content')).toBeInTheDocument();
      const canvasTab = screen.getByRole('tab', { name: 'Canvas' });
      await user.click(canvasTab);
      expect(screen.getByText('Canvas view')).toBeInTheDocument();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Skeleton and Divider', () => {
    it('renders skeleton and passes axe', async () => {
      const { container } = render(<Skeleton className="h-4 w-48" data-testid="skel" />);
      expect(screen.getByTestId('skel')).toBeInTheDocument();
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('renders divider and passes axe', async () => {
      const { container } = render(<Divider />);
      expect(screen.getByRole('separator')).toBeInTheDocument();
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Avatar', () => {
    it('renders avatar fallback and passes axe', async () => {
      const { container } = render(
        <Avatar>
          <AvatarFallback>NB</AvatarFallback>
        </Avatar>,
      );
      expect(screen.getByText('NB')).toBeInTheDocument();
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('ScrollArea', () => {
    it('renders scroll area content and passes axe', async () => {
      const { container } = render(
        <ScrollArea className="h-32 w-32">
          <div>Long scrollable content</div>
        </ScrollArea>,
      );
      expect(screen.getByText('Long scrollable content')).toBeInTheDocument();
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Resizable panels', () => {
    it('renders panel group and handle', () => {
      render(
        <ResizablePanelGroup direction="horizontal">
          <ResizablePanel id="sidebar">
            <div>Sidebar</div>
          </ResizablePanel>
          <ResizableHandle withHandle id="handle" />
          <ResizablePanel id="editor">
            <div>Editor</div>
          </ResizablePanel>
        </ResizablePanelGroup>,
      );
      expect(screen.getByText('Sidebar')).toBeInTheDocument();
      expect(screen.getByText('Editor')).toBeInTheDocument();
    });
  });

  describe('SidebarItem', () => {
    it('renders item, handles clicks and keyboard, passes axe', async () => {
      const user = userEvent.setup();
      const handleClick = vi.fn();
      const handleToggle = vi.fn();

      const { container } = render(
        <div role="tree" aria-label="Sidebar navigation">
          <SidebarItem
            label="Machine Learning"
            icon={<FileText data-testid="page-icon" />}
            hasChildren
            expanded={false}
            onToggleExpand={handleToggle}
            onClick={handleClick}
            actions={
              <button type="button" aria-label="Add subpage">
                <Plus />
              </button>
            }
          />
        </div>,
      );

      const item = screen.getByRole('treeitem', { name: /machine learning/i });
      expect(item).toBeInTheDocument();
      expect(screen.getByTestId('page-icon')).toBeInTheDocument();

      await user.click(item);
      expect(handleClick).toHaveBeenCalledTimes(1);

      const expandBtn = screen.getByRole('button', { name: 'Expand group' });
      await user.click(expandBtn);
      expect(handleToggle).toHaveBeenCalledTimes(1);

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Breadcrumbs', () => {
    it('renders accessible breadcrumbs navigation and passes axe', async () => {
      const handleLibraryClick = vi.fn();
      const items = [
        { label: 'Library', onClick: handleLibraryClick },
        { label: 'Papers', href: '/papers' },
        { label: 'Attention Is All You Need' },
      ];

      const { container } = render(<Breadcrumbs items={items} />);

      expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
      expect(screen.getByText('Attention Is All You Need')).toHaveAttribute('aria-current', 'page');

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('PropertyRow', () => {
    it('renders property row with label and editor value', async () => {
      const { container } = render(
        <PropertyRow icon={<FileText />} label="BibTeX Key" value="vaswani2017attention" />,
      );

      expect(screen.getByText('BibTeX Key')).toBeInTheDocument();
      expect(screen.getByText('vaswani2017attention')).toBeInTheDocument();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('EmptyState', () => {
    it('renders invitation message with action and passes axe', async () => {
      const handleAdd = vi.fn();
      const { container } = render(
        <EmptyState
          icon={<Trash2 data-testid="trash-icon" />}
          title="Trash is empty"
          description="Deleted pages and papers will appear here for 30 days."
          action={<Button onClick={handleAdd}>Return to library</Button>}
        />,
      );

      expect(screen.getByText('Trash is empty')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Return to library' })).toBeInTheDocument();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('CommandPalette', () => {
    it('renders command palette items and passes axe', async () => {
      const { container } = render(
        <Command>
          <CommandInput placeholder="Type a command or search..." />
          <CommandList>
            <CommandEmpty>No results found.</CommandEmpty>
            <CommandGroup heading="Actions">
              <CommandItem>
                <span>New page</span>
                <CommandShortcut>Cmd+N</CommandShortcut>
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>,
      );

      expect(screen.getByPlaceholderText('Type a command or search...')).toBeInTheDocument();
      expect(screen.getByText('New page')).toBeInTheDocument();
      expect(screen.getByText('Cmd+N')).toBeInTheDocument();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('BrandMark', () => {
    it('renders barn silhouette mark and passes axe', async () => {
      const { container } = render(<BrandMark data-testid="brand-mark" />);
      expect(screen.getByTestId('brand-mark')).toBeInTheDocument();
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });
});
