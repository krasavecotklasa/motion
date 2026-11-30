import { browser } from 'wxt/browser';
import type { StorageResult } from './storage';
import type { ExportFile, Note, Settings } from './types';

export type Message =
  | {
      type: 'SAVE_NOTE';
      pageKey: string;
      quote: string;
      prefix: string;
      suffix: string;
      note: string;
      title: string;
    }
  | { type: 'UPDATE_NOTE'; pageKey: string; noteId: string; note: string }
  | { type: 'DELETE_NOTE'; pageKey: string; noteId: string }
  | { type: 'DELETE_NOTES'; ids: string[] }
  | { type: 'PAGE_READY'; pageKey: string }
  | { type: 'NOTES_CHANGED'; pageKey: string }
  | { type: 'CAPTURE_SELECTION' }
  | { type: 'SCROLL_TO_NOTE'; noteId: string }
  | { type: 'EXPORT_NOTES' }
  | { type: 'IMPORT_NOTES'; notes: Note[] }
  | { type: 'GET_SETTINGS' }
  | {
      type: 'UPDATE_SETTINGS';
      highlightColor: string;
      showBadge: boolean;
    };

export type RuntimeMessage = Exclude<
  Message,
  { type: 'CAPTURE_SELECTION' | 'NOTES_CHANGED' | 'SCROLL_TO_NOTE' }
>;
export type TabMessage = Extract<
  Message,
  {
    type: 'CAPTURE_SELECTION' | 'NOTES_CHANGED' | 'SCROLL_TO_NOTE';
  }
>;

export interface ErrorResponse {
  ok: false;
  error: string;
}

export interface MessageResponseMap {
  SAVE_NOTE: StorageResult<Note>;
  UPDATE_NOTE: StorageResult<Note>;
  DELETE_NOTE: StorageResult<void>;
  DELETE_NOTES: StorageResult<string[]>;
  EXPORT_NOTES: { ok: true; file: ExportFile } | ErrorResponse;
  IMPORT_NOTES: { ok: true; imported: number; skipped: number } | ErrorResponse;
  GET_SETTINGS: { ok: true; settings: Settings } | ErrorResponse;
  UPDATE_SETTINGS: StorageResult<Settings> | ErrorResponse;
  PAGE_READY: { ok: true; notes: Note[] } | ErrorResponse;
  NOTES_CHANGED: { ok: true } | ErrorResponse;
  CAPTURE_SELECTION: { ok: true; selection: string } | ErrorResponse;
  SCROLL_TO_NOTE: { ok: true; found: boolean } | ErrorResponse;
}

export type MessageResponseFor<TMessage extends Message> =
  MessageResponseMap[TMessage['type']];
export type MessageResponse = MessageResponseMap[Message['type']];
export type CaptureSelectionMessage = Extract<
  Message,
  { type: 'CAPTURE_SELECTION' }
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isMessage(value: unknown): value is Message {
  if (!isRecord(value) || typeof value.type !== 'string') return false;

  switch (value.type) {
    case 'SAVE_NOTE':
      return (
        typeof value.pageKey === 'string' &&
        typeof value.quote === 'string' &&
        typeof value.prefix === 'string' &&
        typeof value.suffix === 'string' &&
        typeof value.note === 'string' &&
        typeof value.title === 'string'
      );
    case 'UPDATE_NOTE':
      return (
        typeof value.pageKey === 'string' &&
        typeof value.noteId === 'string' &&
        typeof value.note === 'string'
      );
    case 'DELETE_NOTE':
      return (
        typeof value.pageKey === 'string' && typeof value.noteId === 'string'
      );
    case 'DELETE_NOTES':
      return (
        Array.isArray(value.ids) &&
        value.ids.every((id) => typeof id === 'string')
      );
    case 'PAGE_READY':
      return typeof value.pageKey === 'string';
    case 'NOTES_CHANGED':
      return typeof value.pageKey === 'string';
    case 'CAPTURE_SELECTION':
      return true;
    case 'SCROLL_TO_NOTE':
      return typeof value.noteId === 'string';
    case 'EXPORT_NOTES':
    case 'GET_SETTINGS':
      return true;
    case 'IMPORT_NOTES':
      return Array.isArray(value.notes);
    case 'UPDATE_SETTINGS':
      return (
        typeof value.highlightColor === 'string' &&
        typeof value.showBadge === 'boolean'
      );
    default:
      return false;
  }
}

export function sendRuntimeMessage<TMessage extends RuntimeMessage>(
  message: TMessage,
): Promise<MessageResponseFor<TMessage>> {
  return browser.runtime.sendMessage<
    TMessage,
    MessageResponseFor<TMessage>
  >(message);
}

export function sendTabMessage<TMessage extends TabMessage>(
  tabId: number,
  message: TMessage,
): Promise<MessageResponseFor<TMessage>> {
  return browser.tabs.sendMessage<
    TMessage,
    MessageResponseFor<TMessage>
  >(tabId, message);
}
