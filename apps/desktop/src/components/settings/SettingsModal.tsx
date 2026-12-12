// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AppInfo,
  ConnectorStatus,
  InstitutionalProxyConfig,
  RebuildIndexReport,
  SearchIntegrityReport,
} from '@notebarn/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Divider,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@notebarn/ui';
import {
  Archive,
  Bell,
  Check,
  CheckCircle,
  Copy,
  Database,
  FolderInput,
  Globe,
  Info,
  Key,
  Keyboard,
  Loader2,
  Monitor,
  Moon,
  Palette,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import * as React from 'react';
import { categoryText } from '../../lib/categoryText';
import { setCitationLocale, setCitationStyle, useCitationSettings } from '../../lib/citationStyle';
import { t } from '../../lib/i18n';
import { ipc } from '../../lib/ipc';
import { richText } from '../../lib/richText';
import { formatShortcut, type ShortcutDefinition } from '../../lib/shortcuts';
import { AiSettings } from '../ai/AiSettings';
import { BackupSettings } from '../backups/BackupSettings';
import { CitationStylePicker } from '../citations/CitationStylePicker';
import { OnlineLookupsSettings } from '../integrity/OnlineLookupsSettings';
import { UnsignedBuildNote } from '../UnsignedBuildNote';
import { AboutLicenses } from './AboutLicenses';
import { ImportExportSettings } from './ImportExportSettings';
import { SearchSettings } from './SearchSettings';
import { UpdateSettingsSection } from './UpdateSettingsSection';
import { WorkflowSettings } from './WorkflowSettings';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  theme: 'light' | 'dark' | 'system';
  onThemeChange: (theme: 'light' | 'dark' | 'system') => void;
  pageFont: 'sans' | 'serif' | 'mono';
  onPageFontChange: (font: 'sans' | 'serif' | 'mono') => void;
  textSize: 'small' | 'normal' | 'large';
  onTextSizeChange: (size: 'small' | 'normal' | 'large') => void;
  shortcuts: ShortcutDefinition[];
  platform: 'macos' | 'windows' | 'linux';
  workspaceId: string;
  /** Opens a page, for the importers' "Open the imported pages". */
  onOpenPage?: (pageId: string) => void;
  /** Opens at this tab when the number changes. The first-run tour uses it. */
  openTab?: { tab: string; nonce: number } | null;
  /** Leaves the rest of the app usable beside Settings, so the tour card can be reached. */
  nonModal?: boolean;
}

export function SettingsModal({
  isOpen,
  onClose,
  theme,
  onThemeChange,
  pageFont,
  onPageFontChange,
  textSize,
  onTextSizeChange,
  shortcuts,
  platform,
  workspaceId,
  onOpenPage,
  openTab,
  nonModal = false,
}: SettingsModalProps) {
  const [tab, setTab] = React.useState('appearance');

  // The tour opens Settings at the tab a step is about.
  const requestedTab = openTab?.tab;
  const requestNumber = openTab?.nonce;
  React.useEffect(() => {
    if (requestedTab && requestNumber !== undefined) setTab(requestedTab);
  }, [requestedTab, requestNumber]);
  const citation = useCitationSettings();
  const [appInfo, setAppInfo] = React.useState<AppInfo | null>(null);
  const [proxyConfig, setProxyConfig] = React.useState<InstitutionalProxyConfig>({
    proxyUrl: '',
    enabled: false,
  });

  // Search Index & Integrity State
  const [integrityReport, setIntegrityReport] = React.useState<SearchIntegrityReport | null>(null);
  const [rebuildReport, setRebuildReport] = React.useState<RebuildIndexReport | null>(null);
  const [isCheckingIntegrity, setIsCheckingIntegrity] = React.useState(false);
  const [isRebuildingIndex, setIsRebuildingIndex] = React.useState(false);

  // Connector State
  const [connectorStatus, setConnectorStatus] = React.useState<ConnectorStatus | null>(null);
  const [newGeneratedToken, setNewGeneratedToken] = React.useState<string | null>(null);
  const [copiedToken, setCopiedToken] = React.useState(false);
  const [isGeneratingToken, setIsGeneratingToken] = React.useState(false);
  const [isRevokingToken, setIsRevokingToken] = React.useState(false);

  const handleGenerateToken = async () => {
    setIsGeneratingToken(true);
    try {
      const tok = await ipc.generateConnectorToken();
      setNewGeneratedToken(tok);
      setCopiedToken(false);
      const status = await ipc.getConnectorStatus();
      setConnectorStatus(status);
    } catch (err) {
      console.error('Failed to generate pairing token:', err);
    } finally {
      setIsGeneratingToken(false);
    }
  };

  const handleRevokeToken = async () => {
    setIsRevokingToken(true);
    try {
      await ipc.revokeConnectorToken();
      setNewGeneratedToken(null);
      const status = await ipc.getConnectorStatus();
      setConnectorStatus(status);
    } catch (err) {
      console.error('Failed to revoke pairing token:', err);
    } finally {
      setIsRevokingToken(false);
    }
  };

  const handleCopyToken = () => {
    if (newGeneratedToken) {
      navigator.clipboard.writeText(newGeneratedToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    }
  };

  const handleCheckIntegrity = async () => {
    setIsCheckingIntegrity(true);
    try {
      const rep = await ipc.checkSearchIntegrity(workspaceId);
      setIntegrityReport(rep);
    } catch (err) {
      console.error('Integrity check failed:', err);
    } finally {
      setIsCheckingIntegrity(false);
    }
  };

  const handleRebuildIndex = async () => {
    setIsRebuildingIndex(true);
    try {
      const rep = await ipc.rebuildSearchIndex(workspaceId);
      setRebuildReport(rep);
      const integrity = await ipc.checkSearchIntegrity(workspaceId);
      setIntegrityReport(integrity);
    } catch (err) {
      console.error('Rebuild index failed:', err);
    } finally {
      setIsRebuildingIndex(false);
    }
  };

  React.useEffect(() => {
    if (isOpen) {
      ipc.getAppInfo().then(setAppInfo).catch(console.error);
      ipc.getInstitutionalProxyConfig().then(setProxyConfig).catch(console.error);
      ipc.getConnectorStatus().then(setConnectorStatus).catch(console.error);
    }
  }, [isOpen]);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()} modal={!nonModal}>
      <DialogContent
        className="max-w-2xl max-h-[85vh] overflow-hidden flex flex-col p-0"
        data-tour-nonmodal={nonModal ? '' : undefined}
        // A click or Esc meant for the tour card must not close Settings behind it.
        onInteractOutside={(event) => {
          if ((event.target as Element | null)?.closest?.('[data-tour-card]'))
            event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (nonModal) event.preventDefault();
        }}
      >
        <DialogHeader className="p-6 pb-2">
          <DialogTitle>{t('settings.title')}</DialogTitle>
          <DialogDescription>
            {t('settingsModal.manage_your_local_appearance_storage_bac')}
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={setTab}
          className="flex-1 flex flex-col overflow-hidden px-6 pb-6"
        >
          <TabsList className="mb-4 h-auto flex-wrap justify-start gap-1">
            <TabsTrigger value="appearance" className="flex items-center gap-1.5 text-xs">
              <Palette className="h-3.5 w-3.5" />
              <span>{t('settings.tab_appearance')}</span>
            </TabsTrigger>
            <TabsTrigger value="library" className="flex items-center gap-1.5 text-xs">
              <Database className="h-3.5 w-3.5" />
              <span>{t('settings.tab_library')}</span>
            </TabsTrigger>
            <TabsTrigger value="import" className="flex items-center gap-1.5 text-xs">
              <FolderInput className="h-3.5 w-3.5" />
              <span>{t('settings.tab_import')}</span>
            </TabsTrigger>
            <TabsTrigger value="workflow" className="flex items-center gap-1.5 text-xs">
              <Bell className="h-3.5 w-3.5" />
              <span>{t('settings.tab_workflow')}</span>
            </TabsTrigger>
            <TabsTrigger value="ai" className="flex items-center gap-1.5 text-xs">
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t('settings.tab_ai')}</span>
            </TabsTrigger>
            <TabsTrigger value="online" className="flex items-center gap-1.5 text-xs">
              <Radio className="h-3.5 w-3.5" />
              <span>{t('settings.tab_online')}</span>
            </TabsTrigger>
            <TabsTrigger value="search" className="flex items-center gap-1.5 text-xs">
              <Search className="h-3.5 w-3.5" />
              <span>{t('settings.tab_search')}</span>
            </TabsTrigger>
            <TabsTrigger value="connector" className="flex items-center gap-1.5 text-xs">
              <Globe className="h-3.5 w-3.5" />
              <span>{t('settings.tab_connector')}</span>
            </TabsTrigger>
            <TabsTrigger value="backups" className="flex items-center gap-1.5 text-xs">
              <Archive className="h-3.5 w-3.5" />
              <span>{t('settings.tab_backups')}</span>
            </TabsTrigger>
            <TabsTrigger value="shortcuts" className="flex items-center gap-1.5 text-xs">
              <Keyboard className="h-3.5 w-3.5" />
              <span>{t('settings.tab_shortcuts')}</span>
            </TabsTrigger>
            <TabsTrigger value="about" className="flex items-center gap-1.5 text-xs">
              <Info className="h-3.5 w-3.5" />
              <span>{t('settings.tab_about')}</span>
            </TabsTrigger>
          </TabsList>

          <div className="flex-1 overflow-y-auto pr-1 space-y-6 text-sm">
            {/* Appearance Tab */}
            <TabsContent value="appearance" className="space-y-6 mt-0">
              {/* Theme */}
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                  {t('settings.appearance_theme')}
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => onThemeChange('light')}
                    className={`flex items-center justify-center gap-2 rounded-md border p-3 text-xs font-medium transition-colors ${
                      theme === 'light'
                        ? 'border-accent bg-accent/5 text-accent font-semibold'
                        : 'border-border hover:bg-hover text-text-primary'
                    }`}
                  >
                    <Sun className="h-4 w-4" />
                    <span>{t('settings.appearance_theme_light')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onThemeChange('dark')}
                    className={`flex items-center justify-center gap-2 rounded-md border p-3 text-xs font-medium transition-colors ${
                      theme === 'dark'
                        ? 'border-accent bg-accent/5 text-accent font-semibold'
                        : 'border-border hover:bg-hover text-text-primary'
                    }`}
                  >
                    <Moon className="h-4 w-4" />
                    <span>{t('settings.appearance_theme_dark')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onThemeChange('system')}
                    className={`flex items-center justify-center gap-2 rounded-md border p-3 text-xs font-medium transition-colors ${
                      theme === 'system'
                        ? 'border-accent bg-accent/5 text-accent font-semibold'
                        : 'border-border hover:bg-hover text-text-primary'
                    }`}
                  >
                    <Monitor className="h-4 w-4" />
                    <span>{t('settings.appearance_theme_system')}</span>
                  </button>
                </div>
              </div>

              <Divider />

              {/* Font */}
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                  {t('settings.appearance_font')}
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => onPageFontChange('sans')}
                    className={`flex flex-col items-center justify-center gap-1 rounded-md border p-3 text-xs transition-colors font-sans ${
                      pageFont === 'sans'
                        ? 'border-accent bg-accent/5 text-accent font-semibold'
                        : 'border-border hover:bg-hover text-text-primary'
                    }`}
                  >
                    <span className="text-base font-bold">{t('settingsModal.ag')}</span>
                    <span>{t('settings.appearance_font_sans')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onPageFontChange('serif')}
                    className={`flex flex-col items-center justify-center gap-1 rounded-md border p-3 text-xs transition-colors font-serif ${
                      pageFont === 'serif'
                        ? 'border-accent bg-accent/5 text-accent font-semibold'
                        : 'border-border hover:bg-hover text-text-primary'
                    }`}
                  >
                    <span className="text-base font-bold">{t('settingsModal.ag')}</span>
                    <span>{t('settings.appearance_font_serif')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onPageFontChange('mono')}
                    className={`flex flex-col items-center justify-center gap-1 rounded-md border p-3 text-xs transition-colors font-mono ${
                      pageFont === 'mono'
                        ? 'border-accent bg-accent/5 text-accent font-semibold'
                        : 'border-border hover:bg-hover text-text-primary'
                    }`}
                  >
                    <span className="text-base font-bold">{t('settingsModal.ag')}</span>
                    <span>{t('settings.appearance_font_mono')}</span>
                  </button>
                </div>
              </div>

              <Divider />

              {/* Text Size */}
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                  {t('settings.appearance_size')}
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => onTextSizeChange('small')}
                    className={`flex items-center justify-center gap-2 rounded-md border p-2 text-xs font-medium transition-colors ${
                      textSize === 'small'
                        ? 'border-accent bg-accent/5 text-accent font-semibold'
                        : 'border-border hover:bg-hover text-text-primary'
                    }`}
                  >
                    {t('settings.appearance_size_small')}
                  </button>

                  <button
                    type="button"
                    onClick={() => onTextSizeChange('normal')}
                    className={`flex items-center justify-center gap-2 rounded-md border p-2 text-xs font-medium transition-colors ${
                      textSize === 'normal'
                        ? 'border-accent bg-accent/5 text-accent font-semibold'
                        : 'border-border hover:bg-hover text-text-primary'
                    }`}
                  >
                    {t('settings.appearance_size_normal')}
                  </button>

                  <button
                    type="button"
                    onClick={() => onTextSizeChange('large')}
                    className={`flex items-center justify-center gap-2 rounded-md border p-2 text-xs font-medium transition-colors ${
                      textSize === 'large'
                        ? 'border-accent bg-accent/5 text-accent font-semibold'
                        : 'border-border hover:bg-hover text-text-primary'
                    }`}
                  >
                    {t('settings.appearance_size_large')}
                  </button>
                </div>
              </div>
            </TabsContent>

            {/* Library / Storage Tab */}
            <TabsContent value="library" className="space-y-4 mt-0">
              <div
                className="space-y-2"
                data-testid="citation-style-settings"
                data-tour="citation-style"
              >
                <div className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                  {t('settingsModal.citation_style')}
                </div>
                <p className="text-xs text-text-secondary">
                  {t('settingsModal.controls_how_citations_and_bibliographie')}
                </p>
                <CitationStylePicker
                  name="settings-citation-style"
                  styleId={citation.styleId}
                  locale={citation.locale}
                  onStyle={setCitationStyle}
                  onLocale={setCitationLocale}
                />
              </div>
              <Divider />
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                  {t('settings.library_location')}
                </div>
                <div className="rounded-md border border-border bg-sidebar p-3 font-mono text-xs text-text-secondary select-all">
                  {platform === 'windows'
                    ? t('settingsModal.appdata_notebarn_data_notebarn_db')
                    : platform === 'macos'
                      ? t('settingsModal.library_application_support_notebarn_dat')
                      : '~/.local/share/notebarn/data/notebarn.db'}
                </div>
                <p className="text-xs text-text-tertiary">{t('settings.library_location_note')}</p>
              </div>

              <Divider />

              {/* Institutional Proxy */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                      {t('settingsModal.institutional_proxy')}
                    </div>
                    <p className="text-xs text-text-tertiary">
                      {t('settingsModal.route_paywalled_dois_and_links_through')}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={proxyConfig.enabled}
                      onChange={(e) => {
                        const updated = { ...proxyConfig, enabled: e.target.checked };
                        setProxyConfig(updated);
                        ipc.saveInstitutionalProxyConfig(updated).catch(console.error);
                      }}
                      className="rounded border-border accent-accent h-4 w-4"
                    />
                    <span className="font-medium text-text-primary">
                      {t('settingsModal.enable')}
                    </span>
                  </label>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-text-secondary">
                    {richText(t('settingsModal.proxy_url_pattern_use'), {
                      code: <code className="font-mono">%s</code>,
                    })}
                  </label>
                  <input
                    type="text"
                    placeholder="https://login.proxy.library.edu/login?url=%s"
                    value={proxyConfig.proxyUrl}
                    onChange={(e) => {
                      const updated = { ...proxyConfig, proxyUrl: e.target.value };
                      setProxyConfig(updated);
                    }}
                    onBlur={() => {
                      ipc.saveInstitutionalProxyConfig(proxyConfig).catch(console.error);
                    }}
                    className="w-full rounded-md border border-border bg-sidebar p-2 text-xs font-mono text-text-primary outline-none focus:border-accent"
                  />
                  <p className="text-[10px] text-text-tertiary">
                    {t('settingsModal.notebarn_opens_links_directly_in_your')}
                  </p>
                </div>
              </div>

              <Divider />

              {/* Search Index Maintenance */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                      {t('settingsModal.full_text_search_index_fts5')}
                    </div>
                    <p className="text-xs text-text-tertiary">
                      {t('settingsModal.fast_offline_bm25_indexed_search_across')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={handleCheckIntegrity}
                      disabled={isCheckingIntegrity || isRebuildingIndex}
                      className="text-xs h-7 flex items-center gap-1.5"
                    >
                      {isCheckingIntegrity ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-3 w-3" />
                      )}
                      <span>{t('settingsModal.check_integrity')}</span>
                    </Button>

                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={handleRebuildIndex}
                      disabled={isRebuildingIndex || isCheckingIntegrity}
                      className="text-xs h-7 flex items-center gap-1.5"
                    >
                      {isRebuildingIndex ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3 w-3" />
                      )}
                      <span>{t('settingsModal.rebuild_index')}</span>
                    </Button>
                  </div>
                </div>

                {/* Integrity Report Display */}
                {integrityReport && (
                  <div
                    className={`rounded-md border p-3 text-xs space-y-1.5 ${
                      integrityReport.ok
                        ? 'border-emerald-500/30 bg-emerald-500/5 text-text-primary'
                        : 'border-red-500/30 bg-red-500/5 text-text-primary'
                    }`}
                  >
                    <div className="flex items-center justify-between font-medium">
                      <div className="flex items-center gap-1.5">
                        <CheckCircle
                          className={`h-3.5 w-3.5 ${
                            integrityReport.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'
                          }`}
                        />
                        <span>
                          {integrityReport.ok
                            ? t('settingsModal.index_integrity_verified_and_healthy')
                            : t('settingsModal.index_discrepancies_detected')}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-text-tertiary">
                        {t('settingsModal.items_pdf_pages_highlights', {
                          value: String(integrityReport.referenceCount),
                          value2: String(integrityReport.pdfPageCount),
                          value3: String(integrityReport.annotationCount),
                        })}
                      </span>
                    </div>

                    {rebuildReport && (
                      <p className="text-[11px] text-[var(--success)] font-mono">
                        {t('settingsModal.rebuilt_references_in_ms', {
                          value: String(rebuildReport.referencesIndexed),
                          elapsedMs: rebuildReport.elapsedMs.toFixed(1),
                        })}
                      </p>
                    )}

                    {integrityReport.errors.length > 0 && (
                      <ul className="list-disc pl-4 text-[11px] text-[var(--danger)] space-y-0.5">
                        {integrityReport.errors.map((err) => (
                          <li key={err}>{err}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </TabsContent>

            {/* Connector Tab */}
            <TabsContent value="import" className="space-y-6 mt-0">
              <ImportExportSettings workspaceId={workspaceId} onOpenPage={onOpenPage} />
            </TabsContent>

            <TabsContent value="workflow" className="space-y-6 mt-0">
              <WorkflowSettings workspaceId={workspaceId} />
            </TabsContent>

            {/* AI Tab */}
            <TabsContent value="ai" className="space-y-6 mt-0">
              <AiSettings workspaceId={workspaceId} onOpenOnlineLookups={() => setTab('online')} />
            </TabsContent>

            {/* Online lookups Tab */}
            <TabsContent value="online" className="space-y-6 mt-0">
              <OnlineLookupsSettings />
            </TabsContent>

            {/* Search Tab */}
            <TabsContent value="search" className="space-y-6 mt-0">
              <SearchSettings workspaceId={workspaceId} />
            </TabsContent>

            <TabsContent value="connector" className="space-y-6 mt-0">
              <div>
                <h4 className="text-sm font-semibold text-text-primary">
                  {t('settingsModal.browser_connector')}
                </h4>
                <p className="text-xs text-text-tertiary">
                  {t('settingsModal.one_click_capture_from_chrome_edge')}
                </p>
              </div>

              {/* Status Banner */}
              <div className="rounded-md border border-border bg-sidebar/30 p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-secondary">{t('settingsModal.loopback_bridge')}</span>
                  <div className="flex items-center gap-1.5 font-medium">
                    <span
                      className={`inline-block h-2 w-2 rounded-full ${
                        connectorStatus?.isRunning ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                    <span className="text-text-primary">
                      {connectorStatus?.isRunning
                        ? t('settingsModal.active_on_127_0_0_1', { port: connectorStatus.port })
                        : t('settingsModal.stopped')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-secondary">{t('settingsModal.pairing_status')}</span>
                  <div className="flex items-center gap-1.5">
                    {connectorStatus?.isPaired ? (
                      <span className="flex items-center gap-1 text-[var(--success)] font-medium">
                        <CheckCircle className="h-3.5 w-3.5" />
                        <span>{t('settingsModal.paired_with_extension')}</span>
                      </span>
                    ) : (
                      <span className="text-text-tertiary font-medium">
                        {t('settingsModal.unpaired_generate_token_below')}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Token Generation & Management */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h5 className="text-xs font-semibold text-text-primary">
                      {t('settingsModal.pairing_token')}
                    </h5>
                    <p className="text-[11px] text-text-tertiary">
                      {t('settingsModal.stored_in_your_local_os_keychain')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {connectorStatus?.isPaired && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={handleRevokeToken}
                        disabled={isRevokingToken}
                        className="text-xs text-[var(--danger)] hover:text-[var(--danger)] hover:bg-red-500/10"
                      >
                        {isRevokingToken ? (
                          <Loader2 className="h-3 w-3 animate-spin mr-1" />
                        ) : (
                          <Trash2 className="h-3 w-3 mr-1" />
                        )}
                        <span>{t('settingsModal.revoke')}</span>
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="primary"
                      onClick={handleGenerateToken}
                      disabled={isGeneratingToken}
                      className="text-xs flex items-center gap-1.5"
                    >
                      {isGeneratingToken ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Key className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {connectorStatus?.isPaired
                          ? t('settingsModal.regenerate_token')
                          : t('settingsModal.generate_token')}
                      </span>
                    </Button>
                  </div>
                </div>

                {/* Newly Generated Token Reveal Box */}
                {newGeneratedToken && (
                  <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-4 space-y-3 animate-in fade-in duration-200">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                          {t('settingsModal.your_pairing_token_shown_once')}
                        </p>
                        <p className="text-[11px] text-amber-800 dark:text-amber-300">
                          {t('settingsModal.copy_this_token_and_paste_it')}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={handleCopyToken}
                        className="text-xs shrink-0 flex items-center gap-1.5"
                      >
                        {copiedToken ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                            <span>{t('settingsModal.copied')}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>{t('settingsModal.copy_token')}</span>
                          </>
                        )}
                      </Button>
                    </div>

                    <div className="p-2 rounded bg-background/80 border border-border font-mono text-xs select-all break-all text-text-primary">
                      {newGeneratedToken}
                    </div>
                  </div>
                )}
              </div>

              <Divider />

              {/* Extension Setup Guide */}
              <div className="space-y-2">
                <h5 className="text-xs font-semibold text-text-primary">
                  {t('settingsModal.extension_setup')}
                </h5>
                <ol className="list-decimal list-inside text-xs text-text-secondary space-y-1">
                  <li>{t('settingsModal.install_notebarn_connector_in_your_brows')}</li>
                  <li>
                    {richText(t('settingsModal.click_the_notebarn_icon_in_your'), {
                      options: <strong>{t('settingsModal.options')}</strong>,
                    })}
                  </li>
                  <li>
                    {richText(t('settingsModal.enter_port'), {
                      port: <strong>{connectorStatus?.port || 23120}</strong>,
                    })}
                  </li>
                  <li>{t('settingsModal.when_browsing_papers_on_arxiv_pubmed')}</li>
                </ol>
              </div>
            </TabsContent>

            {/* Backups Tab */}
            <TabsContent value="backups" className="mt-0">
              <BackupSettings />
            </TabsContent>

            {/* Shortcuts Tab */}
            <TabsContent value="shortcuts" className="space-y-4 mt-0">
              <div className="rounded-md border border-border divide-y divide-border">
                {shortcuts.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between p-2.5 text-xs hover:bg-hover/50 transition-colors"
                  >
                    <div>
                      <p className="font-medium text-text-primary">{s.description}</p>
                      <p className="text-[10px] text-text-tertiary uppercase">
                        {categoryText(s.category)}
                      </p>
                    </div>

                    <kbd className="rounded bg-sidebar px-2 py-1 font-mono text-xs font-semibold text-text-secondary border border-border shadow-xs">
                      {formatShortcut(s.keys, platform)}
                    </kbd>
                  </div>
                ))}
              </div>
            </TabsContent>

            {/* About Tab */}
            <TabsContent value="about" className="space-y-4 mt-0">
              <div className="rounded-md border border-border bg-sidebar/40 p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-secondary">{t('settings.about_version')}</span>
                  <span className="font-mono font-medium text-text-primary">
                    {appInfo?.version || '0.1.0'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-secondary">{t('settings.about_db_version')}</span>
                  <span className="font-mono font-medium text-text-primary">
                    {appInfo ? String(appInfo.dbVersion) : '1'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-secondary">{t('settings.about_os')}</span>
                  <span className="font-mono text-text-primary">{appInfo?.os || platform}</span>
                </div>
              </div>

              <UnsignedBuildNote />

              <UpdateSettingsSection />

              <AboutLicenses />
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
