// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Button } from '../components/button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '../components/context-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../components/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '../components/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '../components/popover';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../components/sheet';
import { ToastAction } from '../components/toast';
import { Toaster } from '../components/toaster';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/tooltip';
import { toast } from '../components/use-toast';

export const OverlaysAndModals = () => {
  return (
    <div className="flex flex-col gap-8 max-w-lg">
      <Toaster />

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          Tooltip & Popover
        </h3>
        <div className="flex gap-4">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="secondary">Hover for tooltip</Button>
              </TooltipTrigger>
              <TooltipContent>Command Palette (Cmd+K)</TooltipContent>
            </Tooltip>
          </TooltipProvider>

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="secondary">Open popover</Button>
            </PopoverTrigger>
            <PopoverContent>
              <div className="text-sm font-medium mb-1">Quick Filters</div>
              <p className="text-xs text-[var(--text-secondary)]">
                Filter citations by unread, with PDFs, or pending verification.
              </p>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          Dropdown & Context Menu
        </h3>
        <div className="flex gap-4">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary">Page Options</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>Actions</DropdownMenuLabel>
              <DropdownMenuItem>
                Duplicate <DropdownMenuShortcut>Cmd+D</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem>
                Copy link <DropdownMenuShortcut>Cmd+L</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="danger">
                Delete page <DropdownMenuShortcut>Backspace</DropdownMenuShortcut>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <ContextMenu>
            <ContextMenuTrigger asChild>
              <div className="flex h-20 w-48 items-center justify-center rounded-[var(--r-md)] border border-dashed border-[var(--border-strong)] text-xs text-[var(--text-tertiary)] select-none">
                Right click inside
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem>Export as BibTeX</ContextMenuItem>
              <ContextMenuItem>Copy citation</ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem variant="danger">Move to trash</ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          Dialog & Peek Panel (Sheet)
        </h3>
        <div className="flex gap-4">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="primary">Open Dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Import BibTeX</DialogTitle>
                <DialogDescription>
                  Paste BibTeX entries or import a .bib file directly into your local database.
                </DialogDescription>
              </DialogHeader>
              <textarea
                className="w-full h-24 rounded-[var(--r-md)] border border-[var(--border)] p-2 text-xs font-mono bg-[var(--bg-page)]"
                placeholder="@article{vaswani2017attention, ...}"
              />
              <DialogFooter>
                <Button variant="secondary">Cancel</Button>
                <Button variant="primary">Import references</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Sheet>
            <SheetTrigger asChild>
              <Button variant="secondary">Open Peek Panel</Button>
            </SheetTrigger>
            <SheetContent side="right">
              <SheetHeader>
                <SheetTitle>Paper Details</SheetTitle>
                <SheetDescription>
                  Reference metadata, backlinks, and PDF highlights.
                </SheetDescription>
              </SheetHeader>
              <div className="py-4 text-sm text-[var(--text-primary)]">
                <div className="mb-2 font-medium">Authors</div>
                <div className="text-xs text-[var(--text-secondary)] mb-4">
                  Ashish Vaswani, Noam Shazeer, Niki Parmar, Jakob Uszkoreit
                </div>
                <div className="mb-2 font-medium">Year</div>
                <div className="text-xs text-[var(--text-secondary)]">2017</div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">Toasts</h3>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              toast({
                title: 'Library updated',
                description: '3 references imported from arXiv.',
              })
            }
          >
            Default Toast
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              toast({
                variant: 'success',
                title: 'BibTeX verified',
                description: 'Matched with Crossref registry.',
              })
            }
          >
            Success Toast
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              toast({
                variant: 'danger',
                title: 'Offline mode',
                description: 'Sync paused. Changes saved locally.',
                action: <ToastAction altText="Retry connection">Retry</ToastAction>,
              })
            }
          >
            Danger Toast
          </Button>
        </div>
      </div>
    </div>
  );
};
