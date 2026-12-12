// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Yjs Document CRDT Synchronization Wrapper
 *
 * Implements Conflict-Free Replicated Data Type (CRDT) synchronization
 * for rich-text note documents.
 */

import * as Y from 'yjs';

export class NoteDocument {
  public readonly pageId: string;
  public readonly doc: Y.Doc;
  private readonly text: Y.Text;

  constructor(pageId: string, initialContent?: string) {
    this.pageId = pageId;
    this.doc = new Y.Doc();
    this.text = this.doc.getText('content');

    if (initialContent) {
      this.text.insert(0, initialContent);
    }
  }

  public getText(): string {
    return this.text.toString();
  }

  public insert(index: number, content: string): Uint8Array {
    let update!: Uint8Array;
    const handler = (u: Uint8Array) => {
      update = u;
    };
    this.doc.once('update', handler);
    this.text.insert(index, content);
    return update;
  }

  public delete(index: number, length: number): Uint8Array {
    let update!: Uint8Array;
    const handler = (u: Uint8Array) => {
      update = u;
    };
    this.doc.once('update', handler);
    this.text.delete(index, length);
    return update;
  }

  /**
   * Encodes the entire document state as an update binary.
   */
  public encodeFullUpdate(): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc);
  }

  /**
   * Computes a differential update relative to a remote state vector.
   */
  public encodeDiff(targetStateVector?: Uint8Array): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc, targetStateVector);
  }

  /**
   * Returns the current state vector for sync handshakes.
   */
  public getStateVector(): Uint8Array {
    return Y.encodeStateVector(this.doc);
  }

  /**
   * Applies an incoming binary CRDT update.
   */
  public applyUpdate(update: Uint8Array): void {
    Y.applyUpdate(this.doc, update);
  }

  /**
   * Helpers to convert Uint8Array updates to/from base64 for JSON serialization.
   */
  public static toBase64(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('base64');
  }

  public static fromBase64(base64: string): Uint8Array {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
}

