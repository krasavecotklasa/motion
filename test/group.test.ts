import { describe, expect, it } from 'vitest';
import { getHostname, groupNotesByHost } from '../utils/group';
import type { Note } from '../utils/types';

function makeNote(
  id: string,
  pageKey: string,
  createdAt: number,
  title = '',
): Note {
  return {
    id,
    pageKey,
    quote: `quote-${id}`,
    prefix: '',
    suffix: '',
    note: '',
    color: '#ffdc00',
    createdAt,
    updatedAt: createdAt,
    title,
  };
}

describe('getHostname', () => {
  it('strips a leading www from valid hostnames', () => {
    expect(getHostname('https://www.wikipedia.org/wiki/Notes')).toBe(
      'wikipedia.org',
    );
  });

  it('returns other for malformed or hostless URLs', () => {
    expect(getHostname('not a url')).toBe('other');
    expect(getHostname('mailto:notes@example.com')).toBe('other');
  });
});

describe('groupNotesByHost', () => {
  it('sorts hosts, pages by latest note, and page notes oldest first', () => {
    const result = groupNotesByHost({
      'https://google.com/older': [
        makeNote('old', 'https://google.com/older', 1, 'Old'),
        makeNote('new', 'https://google.com/older', 3, 'New'),
      ],
      'https://www.wikipedia.org/wiki/new': [
        makeNote('wiki', 'https://www.wikipedia.org/wiki/new', 4, 'Wikipedia'),
      ],
      'https://google.com/newer': [
        makeNote('recent', 'https://google.com/newer', 5, 'Recent'),
      ],
    });

    expect(result.map(({ host }) => host)).toEqual([
      'google.com',
      'wikipedia.org',
    ]);
    expect(result[0]?.pages.map(({ pageKey }) => pageKey)).toEqual([
      'https://google.com/newer',
      'https://google.com/older',
    ]);
    expect(result[0]?.pages[1]?.notes.map(({ id }) => id)).toEqual([
      'old',
      'new',
    ]);
    expect(result[0]?.noteCount).toBe(3);
  });

  it('groups unparseable page keys under other and ignores empty pages', () => {
    const result = groupNotesByHost({
      invalid: [makeNote('invalid', 'invalid', 1)],
      'https://example.com/empty': [],
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.host).toBe('other');
  });
});
