// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  Database,
  FilterLogic,
  FilterNode,
  FilterOperator,
  GroupSpec,
  Property,
  RollupCalculation,
  SortDirection,
  SortSpec,
} from '@notebarn/core';
import { Button, IconButton } from '@notebarn/ui';
import { Eye, EyeOff, Plus, Trash2, X } from 'lucide-react';
import * as React from 'react';
import {
  canSortOrGroup,
  filterKindFor,
  OPERATOR_LABELS,
  operatorNeedsValue,
  operatorsFor,
  PROPERTY_TYPES,
  parseOptions,
  type ViewLayout,
  type ViewType,
} from '../../lib/database/model';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';

const FIELD =
  'h-8 rounded-[var(--r-sm)] border border-[var(--border)] bg-[var(--bg-page)] px-2 text-[13px] text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]';

/** An input for one value of a property: used by filters and by bulk editing. */
export function ValueField({
  property,
  value,
  onChange,
  label,
}: {
  property: Property;
  value: unknown;
  onChange: (value: unknown) => void;
  label: string;
}) {
  const kind = filterKindFor(property.propertyType);
  const options = parseOptions(property);
  if (kind === 'bool') {
    return (
      <select
        aria-label={label}
        className={FIELD}
        value={value === true ? 'true' : 'false'}
        onChange={(e) => onChange(e.target.value === 'true')}
      >
        <option value="true">{t('viewControls.checked')}</option>
        <option value="false">{t('viewControls.unchecked')}</option>
      </select>
    );
  }
  if (kind === 'choice' || kind === 'multi') {
    return (
      <select
        aria-label={label}
        className={FIELD}
        value={typeof value === 'string' ? value : ''}
        onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
      >
        <option value="">{t('viewControls.choose')}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    );
  }
  if (kind === 'number') {
    return (
      <input
        type="number"
        aria-label={label}
        className={`${FIELD} w-28`}
        value={typeof value === 'number' ? value : ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
    );
  }
  if (kind === 'date') {
    return (
      <input
        type="date"
        aria-label={label}
        className={FIELD}
        value={typeof value === 'string' ? value : ''}
        onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
      />
    );
  }
  return (
    <input
      type="text"
      aria-label={label}
      className={`${FIELD} w-36`}
      value={typeof value === 'string' ? value : ''}
      onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
    />
  );
}

// Filters

type GroupNode = Extract<FilterNode, { kind: 'group' }>;

function emptyGroup(): GroupNode {
  return { kind: 'group', logic: 'and', filters: [] };
}

function defaultCondition(properties: Property[]): FilterNode {
  const property = properties[0];
  const operator = property ? (operatorsFor(property.propertyType)[0] ?? 'is_empty') : 'is_empty';
  return { kind: 'condition', propertyId: property?.id ?? '', operator };
}

function ConditionRow({
  node,
  properties,
  onChange,
  onRemove,
}: {
  node: Extract<FilterNode, { kind: 'condition' }>;
  properties: Property[];
  onChange: (next: FilterNode) => void;
  onRemove: () => void;
}) {
  const property = properties.find((p) => p.id === node.propertyId);
  const operators = property ? operatorsFor(property.propertyType) : [];
  const between = node.operator === 'is_between';
  const range = Array.isArray(node.value) ? (node.value as unknown[]) : [null, null];
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="filter-condition">
      <select
        aria-label={t('viewControls.filter_property')}
        className={FIELD}
        value={node.propertyId}
        onChange={(e) => {
          const next = properties.find((p) => p.id === e.target.value);
          onChange({
            kind: 'condition',
            propertyId: e.target.value,
            operator: next ? (operatorsFor(next.propertyType)[0] ?? 'is_empty') : 'is_empty',
          });
        }}
      >
        {!property && <option value={node.propertyId}>{t('viewControls.missing_property')}</option>}
        {properties.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <select
        aria-label={t('viewControls.filter_operator')}
        className={FIELD}
        value={node.operator}
        onChange={(e) => {
          const operator = e.target.value as FilterOperator;
          onChange({
            ...node,
            operator,
            value: operatorNeedsValue(operator) ? node.value : undefined,
          });
        }}
      >
        {operators.map((o) => (
          <option key={o} value={o}>
            {OPERATOR_LABELS[o]}
          </option>
        ))}
      </select>
      {property && operatorNeedsValue(node.operator) && !between && (
        <ValueField
          property={property}
          label={t('viewControls.filter_value')}
          value={node.value}
          onChange={(value) => onChange({ ...node, value })}
        />
      )}
      {property && between && (
        <>
          <ValueField
            property={property}
            label={t('viewControls.filter_from')}
            value={range[0]}
            onChange={(v) => onChange({ ...node, value: [v, range[1] ?? null] })}
          />
          <ValueField
            property={property}
            label={t('viewControls.filter_to')}
            value={range[1]}
            onChange={(v) => onChange({ ...node, value: [range[0] ?? null, v] })}
          />
        </>
      )}
      <IconButton
        aria-label={t('viewControls.remove_filter')}
        icon={<X className="h-3.5 w-3.5" />}
        onClick={onRemove}
      />
    </div>
  );
}

function GroupEditor({
  node,
  properties,
  depth,
  onChange,
  onRemove,
}: {
  node: GroupNode;
  properties: Property[];
  depth: number;
  onChange: (next: GroupNode) => void;
  onRemove?: () => void;
}) {
  const setChild = (index: number, child: FilterNode | null) => {
    const filters = [...node.filters];
    if (child === null) filters.splice(index, 1);
    else filters[index] = child;
    onChange({ ...node, filters });
  };
  return (
    <div
      className={`space-y-2 ${depth > 0 ? 'rounded-[var(--r-md)] border border-[var(--border)] p-2' : ''}`}
      data-testid="filter-group"
    >
      <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
        <span>{t('viewControls.match')}</span>
        <select
          aria-label={depth > 0 ? t('viewControls.group_logic') : t('viewControls.match_logic')}
          className={FIELD}
          value={node.logic}
          onChange={(e) => onChange({ ...node, logic: e.target.value as FilterLogic })}
        >
          <option value="and">{t('viewControls.all_of')}</option>
          <option value="or">{t('viewControls.any_of')}</option>
        </select>
        <span>{t('viewControls.these')}</span>
        {onRemove && (
          <IconButton
            aria-label={t('viewControls.remove_group')}
            icon={<Trash2 className="h-3.5 w-3.5" />}
            onClick={onRemove}
          />
        )}
      </div>
      {node.filters.map((child, index) => {
        const key = `${index}-${child.kind === 'condition' ? child.propertyId : 'group'}`;
        return child.kind === 'condition' ? (
          <ConditionRow
            key={key}
            node={child}
            properties={properties}
            onChange={(next) => setChild(index, next)}
            onRemove={() => setChild(index, null)}
          />
        ) : (
          <GroupEditor
            key={key}
            node={child}
            properties={properties}
            depth={depth + 1}
            onChange={(next) => setChild(index, next)}
            onRemove={() => setChild(index, null)}
          />
        );
      })}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            onChange({ ...node, filters: [...node.filters, defaultCondition(properties)] })
          }
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {t('viewControls.add_filter')}
        </Button>
        {depth < 3 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              onChange({
                ...node,
                filters: [
                  ...node.filters,
                  { ...emptyGroup(), filters: [defaultCondition(properties)] },
                ],
              })
            }
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {t('viewControls.add_group')}
          </Button>
        )}
      </div>
    </div>
  );
}

export function FilterPanel({
  filter,
  properties,
  onChange,
}: {
  filter: FilterNode | null;
  properties: Property[];
  onChange: (next: FilterNode | null) => void;
}) {
  const root: GroupNode =
    filter?.kind === 'group' ? filter : { ...emptyGroup(), filters: filter ? [filter] : [] };
  return (
    <div className="w-[min(560px,90vw)] space-y-3 p-3">
      <GroupEditor
        node={root}
        properties={properties}
        depth={0}
        onChange={(next) => onChange(next.filters.length === 0 ? null : next)}
      />
      {filter && (
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
          {t('viewControls.clear_all_filters')}
        </Button>
      )}
    </div>
  );
}

// Sorts and grouping

export function SortPanel({
  sorts,
  properties,
  onChange,
}: {
  sorts: SortSpec[];
  properties: Property[];
  onChange: (next: SortSpec[]) => void;
}) {
  const sortable = properties.filter((p) => canSortOrGroup(p.propertyType));
  return (
    <div className="w-[min(420px,90vw)] space-y-2 p-3">
      {sorts.length === 0 && (
        <p className="text-[13px] text-[var(--text-secondary)]">
          {t('viewControls.no_sorts_rows_follow_the_order')}
        </p>
      )}
      {sorts.map((sort, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: sorts have no ids, their position is their identity
        <div key={index} className="flex items-center gap-1.5" data-testid="sort-row">
          <select
            aria-label={t('viewControls.sort_property')}
            className={FIELD}
            value={sort.propertyId}
            onChange={(e) =>
              onChange(
                sorts.map((s, i) => (i === index ? { ...s, propertyId: e.target.value } : s)),
              )
            }
          >
            {sortable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label={t('viewControls.sort_direction')}
            className={FIELD}
            value={sort.direction}
            onChange={(e) =>
              onChange(
                sorts.map((s, i) =>
                  i === index ? { ...s, direction: e.target.value as SortDirection } : s,
                ),
              )
            }
          >
            <option value="asc">{t('viewControls.ascending')}</option>
            <option value="desc">{t('viewControls.descending')}</option>
          </select>
          <IconButton
            aria-label={t('viewControls.remove_sort')}
            icon={<X className="h-3.5 w-3.5" />}
            onClick={() => onChange(sorts.filter((_, i) => i !== index))}
          />
        </div>
      ))}
      <Button
        size="sm"
        variant="ghost"
        disabled={sortable.length === 0}
        onClick={() => {
          const used = new Set(sorts.map((s) => s.propertyId));
          const next = sortable.find((p) => !used.has(p.id)) ?? sortable[0];
          if (next) onChange([...sorts, { propertyId: next.id, direction: 'asc' }]);
        }}
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        {t('viewControls.add_sort')}
      </Button>
    </div>
  );
}

export function GroupPanel({
  group,
  properties,
  onChange,
}: {
  group: GroupSpec | null;
  properties: Property[];
  onChange: (next: GroupSpec | null) => void;
}) {
  const groupable = properties.filter((p) => canSortOrGroup(p.propertyType));
  return (
    <div className="w-[min(340px,90vw)] space-y-2 p-3">
      <label className="block text-[12px] text-[var(--text-secondary)]">
        {t('viewControls.group_by')}
        <select
          aria-label={t('viewControls.group_by_property')}
          className={`${FIELD} mt-1 w-full`}
          value={group?.propertyId ?? ''}
          onChange={(e) =>
            onChange(
              e.target.value
                ? { propertyId: e.target.value, direction: group?.direction ?? 'asc' }
                : null,
            )
          }
        >
          <option value="">{t('viewControls.none')}</option>
          {groupable.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {group && (
        <label className="block text-[12px] text-[var(--text-secondary)]">
          {t('viewControls.order')}
          <select
            aria-label={t('viewControls.group_order')}
            className={`${FIELD} mt-1 w-full`}
            value={group.direction}
            onChange={(e) => onChange({ ...group, direction: e.target.value as SortDirection })}
          >
            <option value="asc">{t('viewControls.ascending')}</option>
            <option value="desc">{t('viewControls.descending')}</option>
          </select>
        </label>
      )}
    </div>
  );
}

// Properties

function optionsToText(property: Property): string {
  return parseOptions(property)
    .map((o) => (o.color && o.color !== 'default' ? `${o.name} | ${o.color}` : o.name))
    .join('\n');
}

function textToOptions(text: string, existing: Property | null, status: boolean) {
  const old = existing ? parseOptions(existing) : [];
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, color] = line.split('|').map((part) => part.trim());
      const match = old.find((o) => o.name.toLowerCase() === (name ?? '').toLowerCase());
      const option: Record<string, unknown> = { name, color: color || match?.color || 'default' };
      if (match) option.id = match.id;
      if (status) option.group = match?.group ?? 'todo';
      return option;
    });
}

export interface PropertyFormValue {
  name: string;
  type: string;
  options?: Record<string, unknown>[];
  /** Formula properties. */
  expression?: string;
  /** Relation properties. */
  targetDatabaseId?: string;
  twoWay?: boolean;
  /** Rollup properties. */
  relationPropertyId?: string;
  targetPropertyId?: string;
  calculation?: RollupCalculation;
}

const CALCULATIONS: { value: RollupCalculation; label: string }[] = [
  { value: 'count', label: t('viewControls.count') },
  { value: 'sum', label: t('viewControls.sum') },
  { value: 'average', label: t('viewControls.average') },
  { value: 'min', label: t('viewControls.min') },
  { value: 'max', label: t('viewControls.max') },
  { value: 'unique', label: t('viewControls.unique_values') },
  { value: 'percent_checked', label: t('viewControls.percent_checked') },
  { value: 'earliest', label: t('viewControls.earliest_date') },
  { value: 'latest', label: t('viewControls.latest_date') },
];

/** The database a relation property links to, from its settings. */
export function relationTarget(property: Property | undefined): string | null {
  if (!property?.config) return null;
  try {
    const parsed = JSON.parse(property.config) as { targetDatabaseId?: string };
    return parsed.targetDatabaseId ?? null;
  } catch {
    return null;
  }
}

export function PropertiesPanel({
  workspaceId,
  properties,
  layout,
  onToggleHidden,
  onCreate,
  onRename,
  onSaveOptions,
  onDelete,
  allowedTypes,
  autoFocusNew = false,
}: {
  workspaceId: string;
  properties: Property[];
  layout: ViewLayout;
  /** Property types a person may add; every type when omitted. */
  allowedTypes?: string[];
  /** Put the cursor in the name of a new property, for when the panel was opened to add one. */
  autoFocusNew?: boolean;
  onToggleHidden: (propertyId: string) => void;
  onCreate: (value: PropertyFormValue) => Promise<void>;
  onRename: (property: Property, name: string) => Promise<void>;
  onSaveOptions: (property: Property, options: Record<string, unknown>[]) => Promise<void>;
  onDelete: (property: Property) => Promise<void>;
}) {
  const [name, setName] = React.useState('');
  const [type, setType] = React.useState('text');
  const [optionText, setOptionText] = React.useState('');
  const [editing, setEditing] = React.useState<string | null>(null);
  const [editName, setEditName] = React.useState('');
  const [editOptions, setEditOptions] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [expression, setExpression] = React.useState('');
  const [databases, setDatabases] = React.useState<Database[]>([]);
  const [targetDatabaseId, setTargetDatabaseId] = React.useState('');
  const [twoWay, setTwoWay] = React.useState(false);
  const [relationPropertyId, setRelationPropertyId] = React.useState('');
  const [targetProperties, setTargetProperties] = React.useState<Property[]>([]);
  const [targetPropertyId, setTargetPropertyId] = React.useState('');
  const [calculation, setCalculation] = React.useState<RollupCalculation>('count');
  const hasOptions = type === 'select' || type === 'multi_select' || type === 'status';
  const relations = properties.filter((p) => p.propertyType === 'relation');

  React.useEffect(() => {
    if (type !== 'relation') return;
    ipc
      .listDatabases(workspaceId)
      .then(setDatabases)
      .catch(() => setDatabases([]));
  }, [type, workspaceId]);

  const rollupTarget = relationTarget(relations.find((p) => p.id === relationPropertyId));
  React.useEffect(() => {
    setTargetPropertyId('');
    if (type !== 'rollup' || !rollupTarget) {
      setTargetProperties([]);
      return;
    }
    ipc
      .listProperties(rollupTarget)
      .then(setTargetProperties)
      .catch(() => setTargetProperties([]));
  }, [type, rollupTarget]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onCreate({
        name,
        type,
        options:
          hasOptions && optionText.trim()
            ? textToOptions(optionText, null, type === 'status')
            : undefined,
        expression: type === 'formula' ? expression : undefined,
        targetDatabaseId: type === 'relation' ? targetDatabaseId : undefined,
        twoWay: type === 'relation' ? twoWay : undefined,
        relationPropertyId: type === 'rollup' ? relationPropertyId : undefined,
        targetPropertyId: type === 'rollup' ? targetPropertyId : undefined,
        calculation: type === 'rollup' ? calculation : undefined,
      });
      setName('');
      setOptionText('');
      setExpression('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-[min(380px,90vw)] space-y-3 p-3">
      <ul
        aria-label={t('viewControls.properties')}
        className="max-h-[280px] space-y-0.5 overflow-auto"
      >
        {properties.map((p) => {
          const hidden = layout.hidden.includes(p.id);
          const isTitle = p.propertyType === 'title';
          const selectLike = ['select', 'multi_select', 'status'].includes(p.propertyType);
          return (
            <li key={p.id} className="rounded-[var(--r-sm)] hover:bg-[var(--bg-hover)]">
              <div className="flex items-center gap-1 px-1.5 py-1">
                <button
                  type="button"
                  disabled={isTitle}
                  aria-label={`${hidden ? t('viewControls.show_2') : t('viewControls.hide')} ${p.name}`}
                  aria-pressed={!hidden}
                  className="rounded-sm p-1 text-[var(--text-secondary)] disabled:opacity-40"
                  onClick={() => onToggleHidden(p.id)}
                >
                  {hidden ? (
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
                <span className="flex-1 truncate text-[13px]">{p.name}</span>
                <span className="text-[11px] text-[var(--text-tertiary)]">
                  {p.propertyType.replace('_', ' ')}
                </span>
                {!isTitle && !p.isSystem && (
                  <button
                    type="button"
                    className="rounded-sm px-1.5 py-0.5 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-active)]"
                    aria-label={t('viewControls.edit_2', { name: p.name })}
                    onClick={() => {
                      setEditing(editing === p.id ? null : p.id);
                      setEditName(p.name);
                      setEditOptions(optionsToText(p));
                    }}
                  >
                    {t('viewControls.edit')}
                  </button>
                )}
              </div>
              {editing === p.id && (
                <div className="space-y-2 border-t border-[var(--border)] p-2">
                  <input
                    aria-label={t('viewControls.property_name')}
                    className={`${FIELD} w-full`}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                  {selectLike && (
                    <textarea
                      aria-label={t('viewControls.options_one_per_line')}
                      className={`${FIELD} h-24 w-full py-1`}
                      placeholder={t('viewControls.one_option_per_line_add_a')}
                      value={editOptions}
                      onChange={(e) => setEditOptions(e.target.value)}
                    />
                  )}
                  <div className="flex justify-between">
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => void onDelete(p).then(() => setEditing(null))}
                    >
                      {t('viewControls.delete_property')}
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={async () => {
                        if (editName.trim() && editName !== p.name) await onRename(p, editName);
                        if (selectLike)
                          await onSaveOptions(
                            p,
                            textToOptions(editOptions, p, p.propertyType === 'status'),
                          );
                        setEditing(null);
                      }}
                    >
                      {t('viewControls.save')}
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <form onSubmit={create} className="space-y-2 border-t border-[var(--border)] pt-3">
        <p className="text-[12px] font-medium text-[var(--text-secondary)]">
          {t('viewControls.add_a_property')}
        </p>
        <div className="flex gap-1.5">
          <input
            // biome-ignore lint/a11y/noAutofocus: the panel opens to add a property, so the name is the next thing typed.
            autoFocus={autoFocusNew}
            aria-label={t('viewControls.new_property_name')}
            className={`${FIELD} min-w-0 flex-1`}
            placeholder={t('viewControls.name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <select
            aria-label={t('viewControls.new_property_type')}
            className={FIELD}
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            {PROPERTY_TYPES.filter((t) => !allowedTypes || allowedTypes.includes(t.type)).map(
              (t) => (
                <option key={t.type} value={t.type}>
                  {t.label}
                </option>
              ),
            )}
          </select>
        </div>
        {hasOptions && (
          <textarea
            aria-label={t('viewControls.new_property_options_one_per_line')}
            className={`${FIELD} h-20 w-full py-1`}
            placeholder={t('viewControls.one_option_per_line_add_a')}
            value={optionText}
            onChange={(e) => setOptionText(e.target.value)}
          />
        )}
        {type === 'formula' && (
          <label className="block text-[12px] text-[var(--text-secondary)]">
            {t('viewControls.formula')}
            <textarea
              aria-label={t('viewControls.formula_expression')}
              className={`${FIELD} mt-1 h-20 w-full py-1 font-mono`}
              placeholder='if(prop("Amount") > 100000, "Major Grant", "Standard Grant")'
              value={expression}
              onChange={(e) => setExpression(e.target.value)}
            />
          </label>
        )}
        {type === 'relation' && (
          <div className="space-y-2">
            <select
              aria-label={t('viewControls.related_database')}
              className={`${FIELD} w-full`}
              value={targetDatabaseId}
              onChange={(e) => setTargetDatabaseId(e.target.value)}
            >
              <option value="">{t('viewControls.link_to_which_database')}</option>
              {databases.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={twoWay}
                onChange={(e) => setTwoWay(e.target.checked)}
              />
              {t('viewControls.also_show_the_links_on_the')}
            </label>
          </div>
        )}
        {type === 'rollup' && (
          <div className="space-y-2">
            <select
              aria-label={t('viewControls.relation_to_roll_up')}
              className={`${FIELD} w-full`}
              value={relationPropertyId}
              onChange={(e) => setRelationPropertyId(e.target.value)}
            >
              <option value="">
                {relations.length
                  ? t('viewControls.which_relation')
                  : t('viewControls.add_a_relation_first')}
              </option>
              {relations.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              aria-label={t('viewControls.property_to_calculate')}
              className={`${FIELD} w-full`}
              value={targetPropertyId}
              onChange={(e) => setTargetPropertyId(e.target.value)}
            >
              <option value="">{t('viewControls.which_property_of_the_linked_rows')}</option>
              {targetProperties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              aria-label={t('viewControls.calculation')}
              className={`${FIELD} w-full`}
              value={calculation}
              onChange={(e) => setCalculation(e.target.value as RollupCalculation)}
            >
              {CALCULATIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        )}
        <Button type="submit" size="sm" variant="secondary" disabled={busy || !name.trim()}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {t('viewControls.add_property')}
        </Button>
      </form>
    </div>
  );
}

// Per-view options

export function ViewOptionsPanel({
  viewType,
  layout,
  properties,
  onChange,
}: {
  viewType: ViewType;
  layout: ViewLayout;
  properties: Property[];
  onChange: (patch: Partial<ViewLayout>) => void;
}) {
  const dates = properties.filter((p) =>
    ['date', 'created_time', 'last_edited_time'].includes(p.propertyType),
  );
  const label = 'text-[12px] text-[var(--text-secondary)] block';
  return (
    <div className="w-[min(320px,90vw)] space-y-3 p-3">
      <label className={label}>
        {t('viewControls.open_rows_in')}
        <select
          aria-label={t('viewControls.open_rows_in')}
          className={`${FIELD} mt-1 w-full`}
          value={layout.openMode}
          onChange={(e) => onChange({ openMode: e.target.value as ViewLayout['openMode'] })}
        >
          <option value="peek">{t('viewControls.side_peek')}</option>
          <option value="modal">{t('viewControls.centre_modal')}</option>
          <option value="page">{t('viewControls.full_page')}</option>
        </select>
      </label>
      {viewType === 'table' && (
        <label className={label}>
          {t('viewControls.row_height')}
          <select
            aria-label={t('viewControls.row_height')}
            className={`${FIELD} mt-1 w-full`}
            value={layout.rowHeight}
            onChange={(e) => onChange({ rowHeight: e.target.value as ViewLayout['rowHeight'] })}
          >
            <option value="compact">{t('viewControls.compact')}</option>
            <option value="normal">{t('viewControls.normal')}</option>
            <option value="tall">{t('viewControls.tall')}</option>
          </select>
        </label>
      )}
      {(viewType === 'gallery' || viewType === 'board') && (
        <label className={label}>
          {t('viewControls.card_size')}
          <select
            aria-label={t('viewControls.card_size')}
            className={`${FIELD} mt-1 w-full`}
            value={layout.cardSize}
            onChange={(e) => onChange({ cardSize: e.target.value as ViewLayout['cardSize'] })}
          >
            <option value="small">{t('viewControls.small')}</option>
            <option value="medium">{t('viewControls.medium')}</option>
            <option value="large">{t('viewControls.large')}</option>
          </select>
        </label>
      )}
      {viewType === 'gallery' && (
        <label className={label}>
          {t('viewControls.cover')}
          <select
            aria-label={t('viewControls.cover_property')}
            className={`${FIELD} mt-1 w-full`}
            value={layout.coverPropertyId ?? ''}
            onChange={(e) => onChange({ coverPropertyId: e.target.value || null })}
          >
            <option value="">{t('viewControls.none')}</option>
            {properties
              .filter((p) => p.propertyType === 'files' || p.propertyType === 'url')
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {(viewType === 'calendar' || viewType === 'timeline') && (
        <label className={label}>
          {viewType === 'timeline' ? t('viewControls.start_date') : t('viewControls.date')}{' '}
          {t('viewControls.property')}
          <select
            aria-label={t('viewControls.date_property')}
            className={`${FIELD} mt-1 w-full`}
            value={layout.dateProperty ?? ''}
            onChange={(e) => onChange({ dateProperty: e.target.value || null })}
          >
            <option value="">
              {dates.length ? t('viewControls.choose') : t('viewControls.no_date_properties')}
            </option>
            {dates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {viewType === 'timeline' && (
        <>
          <label className={label}>
            {t('viewControls.end_date_property')}
            <select
              aria-label={t('viewControls.end_date_property')}
              className={`${FIELD} mt-1 w-full`}
              value={layout.endDateProperty ?? ''}
              onChange={(e) => onChange({ endDateProperty: e.target.value || null })}
            >
              <option value="">{t('viewControls.same_as_start')}</option>
              {dates.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            {t('viewControls.zoom')}
            <select
              aria-label={t('viewControls.timeline_zoom')}
              className={`${FIELD} mt-1 w-full`}
              value={layout.timelineZoom}
              onChange={(e) =>
                onChange({ timelineZoom: e.target.value as ViewLayout['timelineZoom'] })
              }
            >
              <option value="days">{t('viewControls.days')}</option>
              <option value="weeks">{t('viewControls.weeks')}</option>
              <option value="months">{t('viewControls.months')}</option>
            </select>
          </label>
        </>
      )}
      {viewType === 'calendar' && (
        <label className={label}>
          {t('viewControls.show')}
          <select
            aria-label={t('viewControls.calendar_mode')}
            className={`${FIELD} mt-1 w-full`}
            value={layout.calendarMode}
            onChange={(e) =>
              onChange({ calendarMode: e.target.value as ViewLayout['calendarMode'] })
            }
          >
            <option value="month">{t('viewControls.month')}</option>
            <option value="week">{t('viewControls.week')}</option>
          </select>
        </label>
      )}
      {viewType !== 'table' && (
        <fieldset className="space-y-1">
          <legend className="text-[12px] text-[var(--text-secondary)]">
            {t('viewControls.properties_shown_on_cards')}
          </legend>
          {properties
            .filter((p) => p.propertyType !== 'title')
            .map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={!layout.hidden.includes(p.id)}
                  onChange={() =>
                    onChange({
                      hidden: layout.hidden.includes(p.id)
                        ? layout.hidden.filter((id) => id !== p.id)
                        : [...layout.hidden, p.id],
                    })
                  }
                />
                {p.name}
              </label>
            ))}
        </fieldset>
      )}
    </div>
  );
}
