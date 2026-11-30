import { describe, expect, it } from 'vitest';
import { validateImport } from '../utils/validate';

function validExport() {
  return {
    version: 1,
    exportedAt: 123,
    notes: [
      {
        id: 'note-1',
        pageKey: 'https://example.com/page',
        quote: 'selected text',
        prefix: 'before',
        suffix: 'after',
        note: 'a note',
        color: '#ffdc00',
        createdAt: 123,
        updatedAt: 123,
        title: 'Example',
      },
    ],
  };
}

describe('validateImport', () => {
  it('accepts a valid export', () => {
    expect(validateImport(validExport()).ok).toBe(true);
  });

  it('rejects unsupported versions', () => {
    expect(validateImport({ ...validExport(), version: 2 })).toEqual({
      ok: false,
      error: 'Unsupported import version.',
    });
  });

  it('rejects notes with invalid field types', () => {
    const invalid = validExport();
    const note = invalid.notes[0];
    if (note) note.note = 123 as unknown as string;
    expect(validateImport(invalid).ok).toBe(false);
  });
});
