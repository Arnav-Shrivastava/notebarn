// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AiResult,
  AiSettingsView,
  AiWorkspaceSettings,
  Cover,
  EntityKind,
  ExclusionEntry,
  ExclusionState,
  KeyStatus,
  ModelInfo,
  Preview,
  SourceRef,
  StartOutcome,
  UserSafeError,
  WorkspaceAiPatch,
} from '@notebarn/core';

/**
 * AI in the browser (no Tauri, no network). It follows the same order as the real gateway: app
 * switch, key, workspace switch, the "No AI" flag, then consent, and it records what would have
 * been sent so tests can check it. Nothing here proves the real gateway; the Rust tests do.
 */
const MODELS: ModelInfo[] = [
  { id: 'gpt-5-mini', label: 'GPT-5 mini', description: 'Balanced. The default.' },
  { id: 'gpt-5-nano', label: 'GPT-5 nano', description: 'Fastest and cheapest.' },
  { id: 'gpt-5', label: 'GPT-5', description: 'Strongest reasoning.' },
];

export interface SentRequest {
  model: string;
  text: string;
}

interface MockControls {
  /** Everything the mock "sent" to a provider, in order. */
  sent: SentRequest[];
  /** Commands called, for tests. */
  calls: string[];
  /** Pretend the flag on `kind`/`id` reaches it from a flag on another item. */
  setInherited(kind: EntityKind, id: string, holder: Cover | null): void;
  /** Switch AI off or on for the whole app, as Settings, AI does. */
  setAppEnabled(enabled: boolean): void;
  reset(): void;
}

let appEnabled = true;
let keySaved = false;
let workspaces = new Map<string, AiWorkspaceSettings>();
let flags = new Map<string, { kind: EntityKind; id: string; name: string }>();
let inherited = new Map<string, Cover>();
let pending = new Map<string, { preview: Preview; workspaceId: string; flagKeys: string[] }>();

export const mockAiControls: MockControls = {
  sent: [],
  calls: [],
  setInherited(kind, id, holder) {
    if (holder) inherited.set(`${kind}:${id}`, holder);
    else inherited.delete(`${kind}:${id}`);
  },
  setAppEnabled(enabled) {
    appEnabled = enabled;
  },
  reset() {
    appEnabled = true;
    keySaved = false;
    workspaces = new Map();
    flags = new Map();
    inherited = new Map();
    pending = new Map();
    mockAiControls.sent.length = 0;
    mockAiControls.calls.length = 0;
  },
};

export function problem(code: string, message: string): UserSafeError {
  return { code, message, recoverable: true, suggestion: null };
}

export function workspaceOf(id: string): AiWorkspaceSettings {
  let settings = workspaces.get(id);
  if (!settings) {
    settings = {
      workspaceId: id,
      aiEnabled: false,
      model: null,
      skipPreview: false,
    };
    workspaces.set(id, settings);
  }
  return settings;
}

export function exclusionState(kind: EntityKind, id: string): ExclusionState {
  const direct = flags.get(`${kind}:${id}`);
  const cover: Cover | null = direct
    ? { holderKind: kind, holderId: id, holderName: direct.name, inherited: false }
    : (inherited.get(`${kind}:${id}`) ?? null);
  return {
    flagged: Boolean(direct),
    coveredBy: cover,
    reason: cover
      ? cover.inherited
        ? `No AI (from ${cover.holderKind} '${cover.holderName}')`
        : 'No AI'
      : null,
  };
}

/** The first gateway checks: the app switch, a saved key, the workspace switch. */
export async function checkSwitches(workspaceId: string): Promise<void> {
  if (!appEnabled) {
    throw problem(
      'AI_APP_OFF',
      'AI is switched off in Notebarn. Turn on "Use AI in Notebarn" in Settings, AI to use it.',
    );
  }
  if (!keySaved) {
    throw problem(
      'AI_KEY_MISSING',
      "Add your OpenAI key in Settings, AI first. Notebarn keeps it in your system's password manager.",
    );
  }
  if (!workspaceOf(workspaceId).aiEnabled) {
    throw problem(
      'AI_WORKSPACE_OFF',
      'AI is off in this workspace. Turn on "Use AI in this workspace" in Settings, AI.',
    );
  }
}

export function modelFor(workspace: AiWorkspaceSettings): string {
  return MODELS.find((m) => m.id === workspace.model)?.id ?? 'gpt-5-mini';
}

function exactTextOf(words: string, sourceTexts: string[]): string {
  const material = sourceTexts.length
    ? `MATERIAL-START\n${sourceTexts.join('\n\n')}\nMATERIAL-END\n\n`
    : '';
  return `[system]\nYou are a careful research assistant.\n\n[user]\n${material}Request: ${words.trim()}`;
}

function finish(preview: Preview): AiResult {
  mockAiControls.sent.push({ model: preview.model, text: preview.exactText });
  return {
    feature: preview.feature,
    text: `Mock answer to: ${preview.words.trim()}`,
    model: preview.model,
    inputTokens: preview.estimatedTokens,
    outputTokens: 12,
    finishReason: 'stop',
    aiGenerated: true,
  };
}

export const mockAi = {
  async getSettings(workspaceId: string): Promise<AiSettingsView> {
    mockAiControls.calls.push('get_ai_settings');
    return {
      appEnabled,
      workspace: { ...workspaceOf(workspaceId) },
      key: { saved: keySaved },
      models: MODELS,
    };
  },
  async setAppEnabled(enabled: boolean): Promise<void> {
    mockAiControls.calls.push('set_ai_app_enabled');
    appEnabled = enabled;
  },
  async setWorkspaceSettings(
    workspaceId: string,
    patch: WorkspaceAiPatch,
  ): Promise<AiWorkspaceSettings> {
    mockAiControls.calls.push('set_workspace_ai_settings');
    const settings = workspaceOf(workspaceId);
    if (patch.aiEnabled !== null && patch.aiEnabled !== undefined)
      settings.aiEnabled = patch.aiEnabled;
    if (patch.model) settings.model = patch.model;
    if (patch.askBeforeSending) settings.skipPreview = false;
    return { ...settings };
  },
  async saveKey(key: string): Promise<KeyStatus> {
    mockAiControls.calls.push('save_openai_key');
    if (key.trim().length < 20) {
      throw problem(
        'AI_INVALID',
        "That doesn't look like an OpenAI key. Copy it again from your OpenAI account and paste it here.",
      );
    }
    keySaved = true;
    return { saved: true };
  },
  async deleteKey(): Promise<KeyStatus> {
    mockAiControls.calls.push('delete_openai_key');
    keySaved = false;
    return { saved: false };
  },
  async testKey(): Promise<void> {
    mockAiControls.calls.push('test_openai_key');
    if (!appEnabled) throw problem('AI_APP_OFF', 'AI is switched off in Notebarn.');
    if (!keySaved) throw problem('AI_KEY_MISSING', 'Add your OpenAI key in Settings, AI first.');
    // Only the key goes out: no content.
    mockAiControls.sent.push({ model: '-', text: '' });
  },
  async setExclusion(
    _workspaceId: string,
    kind: EntityKind,
    id: string,
    flagged: boolean,
    name = 'Item',
  ): Promise<ExclusionState> {
    mockAiControls.calls.push('set_ai_exclusion');
    if (flagged) flags.set(`${kind}:${id}`, { kind, id, name });
    else flags.delete(`${kind}:${id}`);
    return exclusionState(kind, id);
  },
  async listExclusions(): Promise<ExclusionEntry[]> {
    mockAiControls.calls.push('list_ai_exclusions');
    return [...flags.values()].map((f) => ({
      entityType: f.kind,
      entityId: f.id,
      name: f.name,
    }));
  },
  async exclusionState(kind: EntityKind, id: string): Promise<ExclusionState> {
    mockAiControls.calls.push('get_ai_exclusion_state');
    return exclusionState(kind, id);
  },
  async runSample(
    workspaceId: string,
    words: string,
    sources: SourceRef[],
    target: { entityType: EntityKind; entityId: string } | null,
  ): Promise<StartOutcome> {
    mockAiControls.calls.push('run_ai_sample');
    await checkSwitches(workspaceId);
    if (target) {
      const state = exclusionState(target.entityType, target.entityId);
      if (state.coveredBy) {
        throw problem(
          'AI_NO_AI_FLAG',
          `This item is marked No AI, so nothing from it can be sent to AI. ${state.reason}.`,
        );
      }
    }
    const workspace = workspaceOf(workspaceId);
    let omitted = 0;
    const kept: SourceRef[] = [];
    for (const source of sources) {
      const kind = source.type === 'reference' ? 'reference' : 'page';
      const id = source.type === 'attachment' ? source.id : (source as { id: string }).id;
      if (exclusionState(kind as EntityKind, id).coveredBy) omitted += 1;
      else kept.push(source);
    }
    const model = modelFor(workspace);
    const exactText = exactTextOf(
      words,
      kept.map((s) => `[Source ${(s as { id: string }).id}]`),
    );
    const preview: Preview = {
      id: `preview-${pending.size + 1}-${mockAiControls.calls.length}`,
      feature: 'sample',
      model,
      sources: kept.map((s) => ({
        kind: 'Paper',
        title: `Source ${(s as { id: string }).id}`,
        detail: null,
        characters: 120,
      })),
      words,
      omittedCount: omitted,
      estimatedTokens: Math.ceil(exactText.length / 4),
      exactText,
    };
    if (workspace.skipPreview) {
      return { status: 'done', result: finish(preview) };
    }
    pending.set(preview.id, {
      preview,
      workspaceId,
      flagKeys: kept.map((s) => `reference:${(s as { id: string }).id}`),
    });
    return { status: 'needs_consent', preview };
  },
  async confirm(previewId: string, dontAskAgain: boolean): Promise<AiResult> {
    mockAiControls.calls.push('confirm_ai_preview');
    const entry = pending.get(previewId);
    if (!entry) {
      throw problem(
        'AI_PREVIEW_EXPIRED',
        'This preview is no longer available. Start the action again to see what will be sent.',
      );
    }
    pending.delete(previewId);
    await checkSwitches(entry.workspaceId);
    if (entry.flagKeys.some((key) => flags.has(key))) {
      throw problem(
        'AI_PREVIEW_CHANGED',
        'What would be sent has changed since the preview, so nothing was sent. Start the action again to review it.',
      );
    }
    if (dontAskAgain) workspaceOf(entry.workspaceId).skipPreview = true;
    return finish(entry.preview);
  },
  async cancel(previewId: string): Promise<void> {
    mockAiControls.calls.push('cancel_ai_preview');
    pending.delete(previewId);
  },
};

if (typeof window !== 'undefined') {
  (window as unknown as { __notebarn_ai_mock: MockControls }).__notebarn_ai_mock = mockAiControls;
}
