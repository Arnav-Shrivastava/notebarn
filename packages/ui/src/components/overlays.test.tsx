// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { Button } from './button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from './context-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from './sheet';
import { Toast, ToastDescription, ToastProvider, ToastTitle, ToastViewport } from './toast';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './tooltip';

describe('Overlay Primitives', () => {
  describe('Tooltip', () => {
    it('renders tooltip trigger and passes axe', async () => {
      const { container } = render(
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button>Hover me</Button>
            </TooltipTrigger>
            <TooltipContent>Shortcut: Cmd+K</TooltipContent>
          </Tooltip>
        </TooltipProvider>,
      );

      expect(screen.getByRole('button', { name: 'Hover me' })).toBeInTheDocument();
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Popover', () => {
    it('opens popover on click and passes axe', async () => {
      const user = userEvent.setup();
      const { container } = render(
        <Popover>
          <PopoverTrigger asChild>
            <Button>Open filter</Button>
          </PopoverTrigger>
          <PopoverContent>
            <p>Filter options</p>
          </PopoverContent>
        </Popover>,
      );

      const trigger = screen.getByRole('button', { name: 'Open filter' });
      await user.click(trigger);
      expect(screen.getByText('Filter options')).toBeInTheDocument();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('DropdownMenu', () => {
    it('opens dropdown menu on click and passes axe', async () => {
      const user = userEvent.setup();
      const { container } = render(
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button>Page actions</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Duplicate</DropdownMenuItem>
            <DropdownMenuItem variant="danger">Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>,
      );

      const trigger = screen.getByRole('button', { name: 'Page actions' });
      await user.click(trigger);
      expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('ContextMenu', () => {
    it('renders context menu trigger and passes axe', async () => {
      const { container } = render(
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div className="p-4">Right click here</div>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem>Copy link</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>,
      );

      expect(screen.getByText('Right click here')).toBeInTheDocument();
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Dialog', () => {
    it('opens modal dialog and passes axe', async () => {
      const user = userEvent.setup();
      const { container } = render(
        <Dialog>
          <DialogTrigger asChild>
            <Button>Open settings</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Workspace Settings</DialogTitle>
              <DialogDescription>Manage your workspace preferences.</DialogDescription>
            </DialogHeader>
            <p>Settings body</p>
          </DialogContent>
        </Dialog>,
      );

      const trigger = screen.getByRole('button', { name: 'Open settings' });
      await user.click(trigger);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText('Workspace Settings')).toBeInTheDocument();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Sheet (Peek Panel)', () => {
    it('opens peek panel sheet and passes axe', async () => {
      const user = userEvent.setup();
      const { container } = render(
        <Sheet>
          <SheetTrigger asChild>
            <Button>Open peek panel</Button>
          </SheetTrigger>
          <SheetContent side="right">
            <SheetHeader>
              <SheetTitle>Paper Metadata</SheetTitle>
              <SheetDescription>View citation and bibtex properties.</SheetDescription>
            </SheetHeader>
            <div>Details panel</div>
          </SheetContent>
        </Sheet>,
      );

      const trigger = screen.getByRole('button', { name: 'Open peek panel' });
      await user.click(trigger);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText('Paper Metadata')).toBeInTheDocument();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Toast', () => {
    it('renders toast notification and passes axe', async () => {
      const { container } = render(
        <ToastProvider>
          <Toast variant="success">
            <ToastTitle>Citation exported</ToastTitle>
            <ToastDescription>Copied BibTeX to clipboard.</ToastDescription>
          </Toast>
          <ToastViewport />
        </ToastProvider>,
      );

      expect(screen.getByText('Citation exported')).toBeInTheDocument();
      expect(screen.getByText('Copied BibTeX to clipboard.')).toBeInTheDocument();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });
});
