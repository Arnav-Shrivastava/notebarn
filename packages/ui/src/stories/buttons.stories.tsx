// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { FilePlus, Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '../components/button';
import { IconButton } from '../components/icon-button';

export const AllVariants = () => (
  <div className="flex flex-col gap-6">
    <div>
      <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
        Medium Buttons (h=36px)
      </h3>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary">
          <Plus className="h-4 w-4" /> Save changes
        </Button>
        <Button variant="secondary">Add to library</Button>
        <Button variant="ghost">Export BibTeX</Button>
        <Button variant="danger">
          <Trash2 className="h-4 w-4" /> Delete page
        </Button>
        <Button variant="primary" disabled>
          Disabled
        </Button>
      </div>
    </div>

    <div>
      <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
        Small Buttons (h=28px)
      </h3>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="primary">
          New
        </Button>
        <Button size="sm" variant="secondary">
          Filter
        </Button>
        <Button size="sm" variant="ghost">
          Sort
        </Button>
        <Button size="sm" variant="danger">
          Delete
        </Button>
      </div>
    </div>

    <div>
      <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
        Icon Buttons (with accessible aria-label)
      </h3>
      <div className="flex flex-wrap items-center gap-3">
        <IconButton aria-label="Search items" icon={<Search className="h-4 w-4" />} />
        <IconButton
          aria-label="New page"
          variant="secondary"
          icon={<FilePlus className="h-4 w-4" />}
        />
        <IconButton
          aria-label="Delete selection"
          variant="danger"
          icon={<Trash2 className="h-4 w-4" />}
        />
      </div>
    </div>
  </div>
);
