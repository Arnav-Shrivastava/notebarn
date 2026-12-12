// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Checkbox } from '../components/checkbox';
import { Input } from '../components/input';
import { Kbd } from '../components/kbd';
import { RadioGroup, RadioGroupItem } from '../components/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/select';
import { Switch } from '../components/switch';
import { Textarea } from '../components/textarea';

export const FormControls = () => (
  <div className="flex flex-col gap-6 max-w-md">
    <div className="flex flex-col gap-2">
      <label htmlFor="story-title" className="text-sm font-medium text-[var(--text-primary)]">
        Title
      </label>
      <Input id="story-title" placeholder="Attention Is All You Need" />
    </div>

    <div className="flex flex-col gap-2">
      <label htmlFor="story-abstract" className="text-sm font-medium text-[var(--text-primary)]">
        Abstract
      </label>
      <Textarea
        id="story-abstract"
        placeholder="The dominant sequence transduction models are based on complex recurrent or convolutional neural networks..."
      />
    </div>

    <div className="flex flex-col gap-2">
      <span id="story-type-label" className="text-sm font-medium text-[var(--text-primary)]">
        Publication Type
      </span>
      <Select defaultValue="conference">
        <SelectTrigger aria-labelledby="story-type-label">
          <SelectValue placeholder="Select type" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="journal">Journal article</SelectItem>
          <SelectItem value="conference">Conference paper</SelectItem>
          <SelectItem value="preprint">Preprint (arXiv)</SelectItem>
          <SelectItem value="book">Book chapter</SelectItem>
        </SelectContent>
      </Select>
    </div>

    <div className="flex items-center justify-between rounded-[var(--r-md)] border border-[var(--border)] p-3">
      <div>
        <div className="text-sm font-medium text-[var(--text-primary)]">Local-only encryption</div>
        <div className="text-xs text-[var(--text-secondary)]">
          Encrypt workspace with client-side key
        </div>
      </div>
      <Switch aria-label="Local-only encryption" defaultChecked />
    </div>

    <div className="flex flex-col gap-3">
      <span className="text-sm font-medium text-[var(--text-primary)]">Status</span>
      <div className="flex items-center gap-2.5 text-sm text-[var(--text-primary)]">
        <Checkbox id="status-read" defaultChecked />
        <label htmlFor="status-read" className="cursor-pointer">
          Read full text
        </label>
      </div>
      <div className="flex items-center gap-2.5 text-sm text-[var(--text-primary)]">
        <Checkbox id="status-bibtex" />
        <label htmlFor="status-bibtex" className="cursor-pointer">
          BibTeX verified
        </label>
      </div>
    </div>

    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-[var(--text-primary)]">Font Option</span>
      <RadioGroup defaultValue="sans" aria-label="Page font">
        <div className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
          <RadioGroupItem value="sans" id="font-sans" />
          <label htmlFor="font-sans" className="cursor-pointer">
            Inter (UI + default)
          </label>
        </div>
        <div className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
          <RadioGroupItem value="serif" id="font-serif" />
          <label htmlFor="font-serif" className="cursor-pointer">
            Source Serif 4 (Long-form)
          </label>
        </div>
        <div className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
          <RadioGroupItem value="mono" id="font-mono" />
          <label htmlFor="font-mono" className="cursor-pointer">
            JetBrains Mono (Code)
          </label>
        </div>
      </RadioGroup>
    </div>

    <div>
      <span className="text-sm font-medium text-[var(--text-primary)] block mb-2">Shortcuts</span>
      <div className="flex items-center gap-2">
        <span className="text-xs text-[var(--text-secondary)]">Search:</span>
        <Kbd>Cmd</Kbd> + <Kbd>K</Kbd>
      </div>
    </div>
  </div>
);
