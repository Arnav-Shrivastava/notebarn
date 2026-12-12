// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { BudgetState, NetHost, OpenAlexKeyStatus, ResolverSettings } from '@notebarn/core';
import { Button, Input, Switch } from '@notebarn/ui';
import * as React from 'react';
import { type MessageKey, t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { FollowsSettings } from '../feed/FollowsSettings';
import { errorMessage } from './errorMessage';
import { JournalListsSettings } from './JournalListsSettings';
import { RetractionSettings } from './RetractionSettings';

const LIMITS_NOTE: Record<string, MessageKey> = {
  crossref: 'online.limits_crossref',
  openalex: 'online.limits_openalex',
  pubmed: 'online.limits_pubmed',
  arxiv: 'online.limits_arxiv',
  doi: 'online.limits_doi',
};

const label = (id: string, part: 'name' | 'used' | 'sent') =>
  t(`net.host.${id}.${part}` as MessageKey);

function controlledIn(host: NetHost): string | null {
  switch (host.switch.kind) {
    case 'aiSettings':
      return t('online.always_off_here', { where: t('online.where_ai') });
    case 'onActionOnly':
      return t('online.always_off_here', { where: t('online.where_action') });
    case 'schedule':
      return t('online.always_off_here', { where: t('online.where_schedule') });
    case 'updateCheck':
      return t('online.always_off_here', { where: t('online.where_update') });
    default:
      return null;
  }
}

/**
 * Settings, Online lookups: every host the app can send a request to, in words, with a switch for
 * each lookup service, the optional contact email and OpenAlex key, and today's OpenAlex use. The
 * host list comes from the Rust registry, so this page cannot name fewer hosts than the code can
 * call. The AI tab links here.
 */
export function OnlineLookupsSettings() {
  const [hosts, setHosts] = React.useState<NetHost[] | null>(null);
  const [settings, setSettings] = React.useState<ResolverSettings | null>(null);
  const [key, setKey] = React.useState<OpenAlexKeyStatus | null>(null);
  const [budget, setBudget] = React.useState<BudgetState | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [email, setEmail] = React.useState('');
  const [keyText, setKeyText] = React.useState('');
  const [note, setNote] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const [h, s, k, b] = await Promise.all([
        ipc.listNetworkHosts(),
        ipc.getResolverSettings(),
        ipc.getOpenAlexKeyStatus(),
        ipc.getOpenAlexBudget(),
      ]);
      setHosts(h);
      setSettings(s);
      setEmail(s.contactEmail);
      setKey(k);
      setBudget(b);
    } catch {
      setFailed(true);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const save = async (next: ResolverSettings, saved: string) => {
    try {
      await ipc.saveResolverSettings(next);
      setSettings(next);
      setNote(saved);
    } catch (error) {
      setNote(t('online.save_failed', { message: errorMessage(error) }));
    }
  };

  const toggle = (provider: string, on: boolean) => {
    if (!settings) return;
    void save(
      { ...settings, providerEnabled: { ...settings.providerEnabled, [provider]: on } },
      '',
    );
  };

  const saveKey = async () => {
    try {
      setKey(await ipc.saveOpenAlexKey(keyText));
      setKeyText('');
      setBudget(await ipc.getOpenAlexBudget());
      setNote(null);
    } catch (error) {
      setNote(t('online.key_save_failed', { message: errorMessage(error) }));
    }
  };

  const deleteKey = async () => {
    try {
      setKey(await ipc.deleteOpenAlexKey());
      setBudget(await ipc.getOpenAlexBudget());
      setNote(null);
    } catch (error) {
      setNote(t('online.key_save_failed', { message: errorMessage(error) }));
    }
  };

  if (failed) return <p className="text-xs text-text-secondary">{t('online.load_failed')}</p>;
  if (!hosts || !settings) return null;

  const percent = budget ? Math.round(budget.usedFraction * 100) : 0;

  return (
    <div className="space-y-6" data-testid="online-lookups">
      <section className="space-y-2" aria-labelledby="online-title">
        <h4 id="online-title" className="text-sm font-semibold text-text-primary">
          {t('online.title')}
        </h4>
        <p className="text-xs text-text-secondary">{t('online.intro')}</p>
      </section>

      <RetractionSettings />

      <FollowsSettings />

      <section className="space-y-3" aria-labelledby="online-hosts-title">
        <h5 id="online-hosts-title" className="text-xs font-medium text-text-primary">
          {t('online.hosts_title')}
        </h5>
        <ul className="space-y-3">
          {hosts.map((host) => {
            const provider = host.switch.kind === 'provider' ? host.switch.provider : null;
            const on = provider ? settings.providerEnabled[provider] !== false : null;
            const limits = LIMITS_NOTE[host.id];
            const where = controlledIn(host);
            return (
              <li
                key={host.id}
                className="rounded-md border border-border-subtle p-3 space-y-1"
                data-testid={`online-host-${host.id}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-medium text-text-primary">
                      {label(host.id, 'name')}{' '}
                      <span className="font-normal text-text-secondary">({host.host})</span>
                    </div>
                    <div className="text-[11px] text-text-secondary">{label(host.id, 'used')}</div>
                  </div>
                  {provider ? (
                    <Switch
                      checked={on === true}
                      onCheckedChange={(value) => toggle(provider, value)}
                      aria-label={t('online.switch_label', { name: label(host.id, 'name') })}
                      data-testid={`online-switch-${host.id}`}
                    />
                  ) : null}
                </div>
                <p className="text-[11px] text-text-primary">
                  <span className="font-medium">{t('online.col_sent')}: </span>
                  {label(host.id, 'sent')}
                </p>
                <p className="text-[11px] text-text-secondary">
                  <span className="font-medium">{t('online.col_when')}: </span>
                  {host.when.kind === 'onAction'
                    ? t('online.when_action')
                    : t('online.when_auto', { name: host.when.automaticCheck })}
                </p>
                {where ? <p className="text-[11px] text-text-secondary">{where}</p> : null}
                {limits ? <p className="text-[11px] text-text-secondary">{t(limits)}</p> : null}
                <p className="text-[11px] text-text-secondary">
                  {host.termsReadOn
                    ? t('online.terms_read', { date: host.termsReadOn })
                    : t('online.terms_none')}
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-2" aria-labelledby="online-email-title">
        <h5 id="online-email-title" className="text-xs font-medium text-text-primary">
          {t('online.email_title')}
        </h5>
        <p className="text-[11px] text-text-secondary">{t('online.email_help')}</p>
        <p className="text-[11px] text-text-secondary">{t('online.email_sent_to')}</p>
        <div className="flex items-center gap-2">
          <Input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-label={t('online.email_label')}
            autoComplete="off"
            className="h-8 max-w-xs text-xs"
            data-testid="online-email"
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              void save(
                { ...settings, contactEmail: email.trim() },
                email.trim() ? t('online.email_saved') : t('online.email_cleared'),
              )
            }
            data-testid="online-email-save"
          >
            {t('online.email_save')}
          </Button>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="online-key-title">
        <h5 id="online-key-title" className="text-xs font-medium text-text-primary">
          {t('online.key_title')}
        </h5>
        <p className="text-[11px] text-text-secondary">{t('online.key_help')}</p>
        <p className="text-xs text-text-primary" data-testid="online-key-state">
          {key?.saved ? t('online.key_saved_state') : t('online.key_none_state')}
        </p>
        <div className="flex items-center gap-2">
          <Input
            type="password"
            value={keyText}
            onChange={(event) => setKeyText(event.target.value)}
            aria-label={t('online.key_label')}
            autoComplete="off"
            className="h-8 max-w-xs text-xs"
            data-testid="online-key-input"
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={keyText.trim().length === 0}
            onClick={() => void saveKey()}
            data-testid="online-key-save"
          >
            {t('online.key_save')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!key?.saved}
            onClick={() => void deleteKey()}
            data-testid="online-key-delete"
          >
            {t('online.key_delete')}
          </Button>
        </div>
      </section>

      <section className="space-y-1" aria-labelledby="online-budget-title">
        <h5 id="online-budget-title" className="text-xs font-medium text-text-primary">
          {t('online.budget_title')}
        </h5>
        <p className="text-xs text-text-secondary" data-testid="online-budget">
          {budget?.exhausted ? t('online.budget_exhausted') : t('online.budget_used', { percent })}
        </p>
      </section>

      <JournalListsSettings />

      <section className="space-y-1" aria-labelledby="online-auto-title">
        <h5 id="online-auto-title" className="text-xs font-medium text-text-primary">
          {t('online.auto_title')}
        </h5>
        <p className="text-xs text-text-secondary">{t('online.auto_off')}</p>
      </section>

      <section className="space-y-1" aria-labelledby="online-notice-title">
        <h5 id="online-notice-title" className="text-xs font-medium text-text-primary">
          {t('online.notice_title')}
        </h5>
        <p className="text-[11px] text-text-secondary">{t('online.notice_ncbi')}</p>
        <p className="text-[11px] text-text-secondary">{t('online.notice_arxiv')}</p>
      </section>

      {note ? (
        <p className="text-xs text-text-secondary" data-testid="online-note">
          {note}
        </p>
      ) : null}
    </div>
  );
}
