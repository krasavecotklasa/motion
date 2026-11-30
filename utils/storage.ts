import { storage } from 'wxt/utils/storage';
import { getPageKey } from './url';
import type { Note, Settings } from './types';

export type StorageResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      code: 'not_found' | 'quota_exceeded' | 'storage_error';
      error: string;
    };

export type NewNote = Omit<Note, 'id' | 'createdAt' | 'updatedAt'>;

export async function getNotesByPage(): Promise<Record<string, Note[]>> {
  return notesItem.getValue();
}

const DEFAULT_SETTINGS: Settings = {
  highlightColor: '#ffdc00',
  showBadge: true,
};

const notesItem = storage.defineItem<Record<string, Note[]>>('local:notes', {
  fallback: {},
});

const settingsItem = storage.defineItem<Settings>('sync:settings', {
  fallback: DEFAULT_SETTINGS,
});

const schemaVersionItem = storage.defineItem<number>('local:schemaVersion', {
  fallback: 1,
});

let writeQueue: Promise<void> = Promise.resolve();

function enqueueWrite<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(operation);
  writeQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function toStorageError(error: unknown): StorageResult<never> {
  const message = error instanceof Error ? error.message : String(error);
  const isQuotaError =
    (error instanceof Error && error.name === 'QuotaExceededError') ||
    /quota|QUOTA_BYTES/i.test(message);

  if (isQuotaError) {
    return {
      ok: false,
      code: 'quota_exceeded',
      error: 'Storage full, export and delete old notes',
    };
  }

  return {
    ok: false,
    code: 'storage_error',
    error: `Could not save data: ${message}`,
  };
}

export async function getAllNotes(): Promise<Note[]> {
  const notesByPage = await notesItem.getValue();
  return Object.values(notesByPage).flat();
}

export async function getNotesForPage(url: string): Promise<Note[]> {
  const notesByPage = await notesItem.getValue();
  return notesByPage[getPageKey(url)] ?? [];
}

export async function getSettings(): Promise<Settings> {
  const stored = await settingsItem.getValue();
  const settings: Settings = {
    highlightColor:
      typeof stored.highlightColor === 'string'
        ? stored.highlightColor
        : DEFAULT_SETTINGS.highlightColor,
    showBadge:
      typeof stored.showBadge === 'boolean'
        ? stored.showBadge
        : DEFAULT_SETTINGS.showBadge,
  };

  if (
    stored.highlightColor !== settings.highlightColor ||
    stored.showBadge !== settings.showBadge
  ) {
    await settingsItem.setValue(settings);
  }

  const schemaVersion = await schemaVersionItem.getValue();
  if (schemaVersion !== 1) {
    await schemaVersionItem.setValue(1);
  }

  return settings;
}

export async function addNote(
  pageKey: string,
  details: NewNote,
): Promise<StorageResult<Note>> {
  try {
    return await enqueueWrite(async () => {
      const notesByPage = { ...(await notesItem.getValue()) };
      const key = getPageKey(pageKey);
      const now = Date.now();
      const note: Note = {
        id: crypto.randomUUID(),
        ...details,
        createdAt: now,
        updatedAt: now,
      };

      notesByPage[key] = [...(notesByPage[key] ?? []), note];
      await notesItem.setValue(notesByPage);
      return { ok: true, value: note };
    });
  } catch (error) {
    return toStorageError(error);
  }
}

export async function updateNote(
  pageKey: string,
  noteId: string,
  text: string,
): Promise<StorageResult<Note>> {
  try {
    return await enqueueWrite(async () => {
      const notesByPage = { ...(await notesItem.getValue()) };
      const key = getPageKey(pageKey);
      const notes = notesByPage[key] ?? [];
      const note = notes.find((item) => item.id === noteId);

      if (!note) {
        return {
          ok: false,
          code: 'not_found',
          error: 'Note not found for this page.',
        };
      }

      const updatedNote: Note = { ...note, note: text, updatedAt: Date.now() };
      notesByPage[key] = notes.map((item) =>
        item.id === noteId ? updatedNote : item,
      );
      await notesItem.setValue(notesByPage);
      return { ok: true, value: updatedNote };
    });
  } catch (error) {
    return toStorageError(error);
  }
}

export async function updateSettings(
  settings: Settings,
): Promise<StorageResult<Settings>> {
  try {
    return await enqueueWrite(async () => {
      await settingsItem.setValue(settings);
      return { ok: true, value: settings };
    });
  } catch (error) {
    return toStorageError(error);
  }
}

export async function updateAllNoteColors(
  color: string,
): Promise<StorageResult<string[]>> {
  try {
    return await enqueueWrite(async () => {
      const notesByPage = { ...(await notesItem.getValue()) };
      const changedPageKeys: string[] = [];
      const now = Date.now();

      for (const [pageKey, pageNotes] of Object.entries(notesByPage)) {
        let changed = false;
        const updatedNotes = pageNotes.map((note) => {
          if (note.color === color) return note;
          changed = true;
          return { ...note, color, updatedAt: now };
        });

        if (changed) {
          notesByPage[pageKey] = updatedNotes;
          changedPageKeys.push(pageKey);
        }
      }

      if (changedPageKeys.length > 0) {
        await notesItem.setValue(notesByPage);
      }

      return { ok: true, value: changedPageKeys };
    });
  } catch (error) {
    return toStorageError(error);
  }
}

export async function importNotes(
  notes: Note[],
): Promise<
  StorageResult<{ imported: number; skipped: number; pageKeys: string[] }>
> {
  try {
    return await enqueueWrite(async () => {
      const notesByPage = { ...(await notesItem.getValue()) };
      const existingIds = new Set(
        Object.values(notesByPage).flatMap((pageNotes) =>
          pageNotes.map((note) => note.id),
        ),
      );
      const changedPageKeys = new Set<string>();
      let imported = 0;
      let skipped = 0;

      for (const note of notes) {
        if (existingIds.has(note.id)) {
          skipped++;
          continue;
        }

        // Add IDs as we go so duplicates within this import are skipped too.
        existingIds.add(note.id);
        notesByPage[note.pageKey] = [
          ...(notesByPage[note.pageKey] ?? []),
          note,
        ];
        changedPageKeys.add(note.pageKey);
        imported++;
      }

      if (imported > 0) await notesItem.setValue(notesByPage);
      return {
        ok: true,
        value: {
          imported,
          skipped,
          pageKeys: [...changedPageKeys],
        },
      };
    });
  } catch (error) {
    return toStorageError(error);
  }
}

export async function deleteNote(
  pageKey: string,
  noteId: string,
): Promise<StorageResult<void>> {
  try {
    return await enqueueWrite(async () => {
      const notesByPage = { ...(await notesItem.getValue()) };
      const key = getPageKey(pageKey);
      const notes = notesByPage[key] ?? [];

      if (!notes.some((note) => note.id === noteId)) {
        return {
          ok: false,
          code: 'not_found',
          error: 'Note not found for this page.',
        };
      }

      notesByPage[key] = notes.filter((note) => note.id !== noteId);
      await notesItem.setValue(notesByPage);
      return { ok: true, value: undefined };
    });
  } catch (error) {
    return toStorageError(error);
  }
}

export async function deleteNotes(
  ids: string[],
): Promise<StorageResult<string[]>> {
  try {
    return await enqueueWrite(async () => {
      const notesByPage = { ...(await notesItem.getValue()) };
      const idsToDelete = new Set(ids);
      const changedPageKeys: string[] = [];

      for (const [pageKey, notes] of Object.entries(notesByPage)) {
        const remainingNotes = notes.filter((note) => !idsToDelete.has(note.id));
        if (remainingNotes.length !== notes.length) {
          notesByPage[pageKey] = remainingNotes;
          changedPageKeys.push(pageKey);
        }
      }

      if (changedPageKeys.length === 0) {
        return {
          ok: false,
          code: 'not_found',
          error: 'No matching notes were found.',
        };
      }

      await notesItem.setValue(notesByPage);
      return { ok: true, value: changedPageKeys };
    });
  } catch (error) {
    return toStorageError(error);
  }
}
