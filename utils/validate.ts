import type { Note } from './types';

export type ImportValidationResult =
  | { ok: true; notes: Note[] }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function validateNote(value: unknown, index: number): Note | string {
  if (!isRecord(value)) return `Note ${index + 1}: expected an object.`;

  if (typeof value.id !== 'string' || value.id.length === 0) {
    return `Note ${index + 1}: id must be a non-empty string.`;
  }
  if (typeof value.pageKey !== 'string' || value.pageKey.length === 0) {
    return `Note ${index + 1}: pageKey must be a non-empty string.`;
  }
  if (!isString(value.quote) || value.quote.length < 1 || value.quote.length > 1000) {
    return `Note ${index + 1}: quote must contain 1 to 1000 characters.`;
  }
  if (!isString(value.prefix) || value.prefix.length > 32) {
    return `Note ${index + 1}: prefix must be a string of at most 32 characters.`;
  }
  if (!isString(value.suffix) || value.suffix.length > 32) {
    return `Note ${index + 1}: suffix must be a string of at most 32 characters.`;
  }
  if (!isString(value.note) || value.note.length > 500) {
    return `Note ${index + 1}: note must be a string of at most 500 characters.`;
  }
  if (!isString(value.color) || !/^#[0-9a-f]{6}$/i.test(value.color)) {
    return `Note ${index + 1}: color must be a #rrggbb string.`;
  }
  if (typeof value.createdAt !== 'number' || !Number.isFinite(value.createdAt)) {
    return `Note ${index + 1}: createdAt must be a finite number.`;
  }
  if (typeof value.updatedAt !== 'number' || !Number.isFinite(value.updatedAt)) {
    return `Note ${index + 1}: updatedAt must be a finite number.`;
  }
  if (!isString(value.title) || value.title.length > 300) {
    return `Note ${index + 1}: title must be a string of at most 300 characters.`;
  }

  return {
    id: value.id,
    pageKey: value.pageKey,
    quote: value.quote,
    prefix: value.prefix,
    suffix: value.suffix,
    note: value.note,
    color: value.color,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    title: value.title,
  };
}

export function validateImport(data: unknown): ImportValidationResult {
  if (!isRecord(data)) {
    return { ok: false, error: 'Import file must contain a JSON object.' };
  }
  if (data.version !== 1) {
    return { ok: false, error: 'Unsupported import version.' };
  }
  if (typeof data.exportedAt !== 'number') {
    return { ok: false, error: 'exportedAt must be a number.' };
  }
  if (!Array.isArray(data.notes)) {
    return { ok: false, error: 'notes must be an array.' };
  }

  const notes: Note[] = [];
  for (let index = 0; index < data.notes.length; index++) {
    const note = validateNote(data.notes[index], index);
    if (typeof note === 'string') return { ok: false, error: note };
    notes.push(note);
  }

  return { ok: true, notes };
}
