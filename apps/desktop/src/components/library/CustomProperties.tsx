// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Property } from '@notebarn/core';
import * as React from 'react';
import { parseValues } from '../../lib/database/model';
import { referencesDatabaseId } from '../../lib/database/referenceFields';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { Field } from '../database/RowPage';
import { useDatabaseChanges } from '../database/useDatabase';

/**
 * The properties a person added to references (rating, methodology, read date...), shown and
 * edited in the item panel next to the standard metadata. Their values are kept apart from the
 * reference, so editing them never touches the reference itself.
 */
export function CustomProperties({
  referenceId,
  workspaceId,
}: {
  referenceId: string;
  workspaceId: string;
}) {
  const databaseId = referencesDatabaseId(workspaceId);
  const changes = useDatabaseChanges(databaseId);
  const [properties, setProperties] = React.useState<Property[]>([]);
  const [values, setValues] = React.useState<Record<string, unknown>>({});
  const [error, setError] = React.useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `changes` reloads the values on purpose.
  React.useEffect(() => {
    let cancelled = false;
    Promise.all([ipc.listProperties(databaseId), ipc.getRow(referenceId)])
      .then(([all, row]) => {
        if (cancelled) return;
        setProperties(all.filter((p) => !p.isSystem));
        setValues(parseValues(row));
      })
      .catch(() => {
        if (!cancelled) setProperties([]);
      });
    return () => {
      cancelled = true;
    };
  }, [databaseId, referenceId, changes]);

  if (properties.length === 0) return null;

  const commit = async (property: Property, value: unknown) => {
    try {
      const row = await ipc.updateRow(referenceId, { values: { [property.id]: value } });
      setValues(parseValues(row));
      setError(null);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t('customProperties.that_value_could_not_be_saved'),
      );
      throw e;
    }
  };

  return (
    <div className="flex flex-col gap-1.5" data-testid="custom-properties">
      <span className="font-semibold text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
        {t('customProperties.custom_properties')}
      </span>
      {properties.map((property) => (
        <Field
          key={property.id}
          property={property}
          value={values[property.id]}
          onCommit={(value) => commit(property, value)}
        />
      ))}
      {error && (
        <p role="alert" className="text-[12px] text-[var(--danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
