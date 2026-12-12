// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Search } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { Badge, Tag } from './badge';
import { Button } from './button';
import { Checkbox } from './checkbox';
import { IconButton } from './icon-button';
import { Input } from './input';
import { Kbd } from './kbd';
import { RadioGroup, RadioGroupItem } from './radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';
import { Switch } from './switch';
import { Textarea } from './textarea';

describe('Form and Button Primitives', () => {
  describe('Button', () => {
    it('renders and responds to clicks', async () => {
      const user = userEvent.setup();
      const handleClick = vi.fn();
      const { container } = render(
        <Button onClick={handleClick} variant="primary">
          Save changes
        </Button>,
      );

      const button = screen.getByRole('button', { name: /save changes/i });
      expect(button).toBeInTheDocument();
      await user.click(button);
      expect(handleClick).toHaveBeenCalledTimes(1);

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('honors disabled state and prevents click', async () => {
      const user = userEvent.setup();
      const handleClick = vi.fn();
      render(
        <Button onClick={handleClick} disabled>
          Disabled
        </Button>,
      );

      const button = screen.getByRole('button', { name: /disabled/i });
      expect(button).toBeDisabled();
      await user.click(button);
      expect(handleClick).not.toHaveBeenCalled();
    });
  });

  describe('IconButton', () => {
    it('renders with accessible label and passes axe', async () => {
      const user = userEvent.setup();
      const handleClick = vi.fn();
      const { container } = render(
        <IconButton
          aria-label="Search workspace"
          onClick={handleClick}
          icon={<Search data-testid="search-icon" />}
        />,
      );

      const button = screen.getByRole('button', { name: 'Search workspace' });
      expect(button).toBeInTheDocument();
      expect(screen.getByTestId('search-icon')).toBeInTheDocument();

      await user.click(button);
      expect(handleClick).toHaveBeenCalledTimes(1);

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Input and Textarea', () => {
    it('Input accepts typing and has proper accessibility attributes', async () => {
      const user = userEvent.setup();
      const handleChange = vi.fn();
      const { container } = render(
        <label htmlFor="test-input">
          Title
          <Input id="test-input" placeholder="Page title..." onChange={handleChange} />
        </label>,
      );

      const input = screen.getByLabelText(/title/i);
      await user.type(input, 'Research Notes');
      expect(input).toHaveValue('Research Notes');

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('Textarea accepts multiline typing and passes axe', async () => {
      const user = userEvent.setup();
      const { container } = render(
        <label htmlFor="test-textarea">
          Description
          <Textarea id="test-textarea" placeholder="Add details..." />
        </label>,
      );

      const textarea = screen.getByLabelText(/description/i);
      await user.type(textarea, 'Line 1\nLine 2');
      expect(textarea).toHaveValue('Line 1\nLine 2');

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Select', () => {
    it('renders select trigger and passes axe', async () => {
      const { container } = render(
        <Select defaultValue="academic">
          <SelectTrigger aria-label="Paper category">
            <SelectValue placeholder="Select type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="academic">Academic paper</SelectItem>
            <SelectItem value="book">Book</SelectItem>
          </SelectContent>
        </Select>,
      );

      const trigger = screen.getByRole('combobox', { name: 'Paper category' });
      expect(trigger).toBeInTheDocument();

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Switch', () => {
    it('toggles value on click and passes axe', async () => {
      const user = userEvent.setup();
      const handleCheckedChange = vi.fn();
      const { container } = render(
        <label htmlFor="offline-switch">
          Offline sync
          <Switch id="offline-switch" onCheckedChange={handleCheckedChange} />
        </label>,
      );

      const toggle = screen.getByRole('switch', { name: /offline sync/i });
      expect(toggle).toHaveAttribute('data-state', 'unchecked');

      await user.click(toggle);
      expect(handleCheckedChange).toHaveBeenCalledWith(true);

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Checkbox', () => {
    it('toggles checked state and passes axe', async () => {
      const user = userEvent.setup();
      const handleCheckedChange = vi.fn();
      const { container } = render(
        <label htmlFor="agree-checkbox">
          Completed
          <Checkbox id="agree-checkbox" onCheckedChange={handleCheckedChange} />
        </label>,
      );

      const checkbox = screen.getByRole('checkbox', { name: /completed/i });
      expect(checkbox).toHaveAttribute('data-state', 'unchecked');

      await user.click(checkbox);
      expect(handleCheckedChange).toHaveBeenCalledWith(true);

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('RadioGroup', () => {
    it('selects radio item and passes axe', async () => {
      const user = userEvent.setup();
      const { container } = render(
        <RadioGroup defaultValue="inter" aria-label="Font selection">
          <label htmlFor="r1">
            <RadioGroupItem value="inter" id="r1" />
            Inter
          </label>
          <label htmlFor="r2">
            <RadioGroupItem value="source-serif" id="r2" />
            Source Serif
          </label>
        </RadioGroup>,
      );

      const item1 = screen.getByRole('radio', { name: /inter/i });
      const item2 = screen.getByRole('radio', { name: /source serif/i });
      expect(item1).toHaveAttribute('data-state', 'checked');

      await user.click(item2);
      expect(item2).toHaveAttribute('data-state', 'checked');

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('Kbd', () => {
    it('renders shortcut text', () => {
      render(<Kbd>Cmd</Kbd>);
      expect(screen.getByText('Cmd')).toBeInTheDocument();
    });
  });

  describe('Badge / Tag', () => {
    it('renders with 9 block colors and handles remove', async () => {
      const user = userEvent.setup();
      const handleRemove = vi.fn();
      const colors = [
        'gray',
        'brown',
        'orange',
        'yellow',
        'green',
        'blue',
        'purple',
        'pink',
        'red',
      ] as const;

      for (const color of colors) {
        const { unmount } = render(<Badge color={color}>{color}</Badge>);
        expect(screen.getByText(color)).toBeInTheDocument();
        unmount();
      }

      const { container } = render(
        <Tag color="yellow" onRemove={handleRemove} removeLabel="Remove priority tag">
          High Priority
        </Tag>,
      );

      expect(screen.getByText('High Priority')).toBeInTheDocument();
      const removeBtn = screen.getByRole('button', { name: 'Remove priority tag' });
      await user.click(removeBtn);
      expect(handleRemove).toHaveBeenCalledTimes(1);

      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });
});
