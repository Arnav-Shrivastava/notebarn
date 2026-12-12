// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { Badge, type BadgeColor, Tag } from '../components/badge';

export const AllNineBlockColors = () => {
  const colors: BadgeColor[] = [
    'default',
    'gray',
    'brown',
    'orange',
    'yellow',
    'green',
    'blue',
    'purple',
    'pink',
    'red',
  ];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          Small Badges (12px caption)
        </h3>
        <div className="flex flex-wrap gap-2">
          {colors.map((c) => (
            <Badge key={c} color={c} size="sm">
              {c.charAt(0).toUpperCase() + c.slice(1)}
            </Badge>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">
          Medium Badges (13px small)
        </h3>
        <div className="flex flex-wrap gap-2">
          {colors.map((c) => (
            <Badge key={c} color={c} size="md">
              {c.charAt(0).toUpperCase() + c.slice(1)}
            </Badge>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 text-[var(--text-secondary)]">Removable Tags</h3>
        <div className="flex flex-wrap gap-2">
          <Tag color="yellow" onRemove={() => alert('Removed tag')}>
            High priority
          </Tag>
          <Tag color="green" onRemove={() => alert('Removed tag')}>
            NeurIPS 2024
          </Tag>
          <Tag color="blue" onRemove={() => alert('Removed tag')}>
            Transformers
          </Tag>
          <Tag color="purple" onRemove={() => alert('Removed tag')}>
            Attention
          </Tag>
        </div>
      </div>
    </div>
  );
};
