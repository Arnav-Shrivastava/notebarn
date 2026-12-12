// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Central Keyboard Shortcut Framework for Notebarn.
 * Provides central registration, conflict detection, platform-aware labels,
 * and keydown listening.
 */

export type ShortcutCategory = 'General' | 'Navigation' | 'Pages' | 'View';

export interface ShortcutDefinition {
  id: string;
  keys: string[]; // e.g. ['Mod', 'k'], ['Mod', 'Shift', 'p']
  description: string;
  category: ShortcutCategory;
  action: () => void;
  allowInInput?: boolean;
}

export function formatKey(key: string, platform: 'macos' | 'windows' | 'linux'): string {
  const isMac = platform === 'macos';
  const lower = key.toLowerCase();

  if (lower === 'mod') {
    return isMac ? '⌘' : 'Ctrl';
  }
  if (lower === 'alt') {
    return isMac ? '⌥' : 'Alt';
  }
  if (lower === 'shift') {
    return isMac ? '⇧' : 'Shift';
  }
  if (lower === 'ctrl') {
    return isMac ? '⌃' : 'Ctrl';
  }
  if (lower === 'enter') {
    return isMac ? '↵' : 'Enter';
  }
  if (lower === 'backspace') {
    return isMac ? '⌫' : 'Backspace';
  }
  if (lower === 'escape') {
    return 'Esc';
  }

  return key.toUpperCase();
}

export function formatShortcut(keys: string[], platform: 'macos' | 'windows' | 'linux'): string {
  const formatted = keys.map((k) => formatKey(k, platform));
  return platform === 'macos' ? formatted.join('') : formatted.join('+');
}

export class ShortcutRegistry {
  private shortcuts: Map<string, ShortcutDefinition> = new Map();
  private keyMap: Map<string, string> = new Map(); // normalized key string -> shortcut id

  private normalizeKeys(keys: string[]): string {
    return keys
      .map((k) => k.toLowerCase())
      .sort()
      .join('+');
  }

  register(definition: ShortcutDefinition): boolean {
    const keySig = this.normalizeKeys(definition.keys);
    const existingId = this.keyMap.get(keySig);

    if (existingId && existingId !== definition.id) {
      console.warn(
        `Shortcut conflict detected! "${definition.id}" conflicts with "${existingId}" for keys [${definition.keys.join(
          '+',
        )}]. Overwriting.`,
      );
    }

    this.shortcuts.set(definition.id, definition);
    this.keyMap.set(keySig, definition.id);
    return !existingId || existingId === definition.id;
  }

  unregister(id: string): void {
    const def = this.shortcuts.get(id);
    if (def) {
      const keySig = this.normalizeKeys(def.keys);
      this.keyMap.delete(keySig);
      this.shortcuts.delete(id);
    }
  }

  getAll(): ShortcutDefinition[] {
    return Array.from(this.shortcuts.values());
  }

  getByCategory(category: ShortcutCategory): ShortcutDefinition[] {
    return this.getAll().filter((s) => s.category === category);
  }

  handleKeyDown(event: KeyboardEvent, platform: 'macos' | 'windows' | 'linux'): boolean {
    const isMac = platform === 'macos';
    const activeEl = document.activeElement;
    const isInput =
      activeEl &&
      (activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.getAttribute('contenteditable') === 'true');

    const pressedKeys: string[] = [];
    if (isMac ? event.metaKey : event.ctrlKey) pressedKeys.push('mod');
    if (event.altKey) pressedKeys.push('alt');
    if (event.shiftKey) pressedKeys.push('shift');
    if (isMac && event.ctrlKey) pressedKeys.push('ctrl');

    const keyName = event.key.toLowerCase();
    if (!['meta', 'control', 'alt', 'shift'].includes(keyName)) {
      pressedKeys.push(keyName);
    }

    const keySig = this.normalizeKeys(pressedKeys);
    const matchedId = this.keyMap.get(keySig);

    if (matchedId) {
      const def = this.shortcuts.get(matchedId);
      if (def) {
        if (isInput && !def.allowInInput) {
          return false;
        }
        event.preventDefault();
        def.action();
        return true;
      }
    }

    return false;
  }
}
