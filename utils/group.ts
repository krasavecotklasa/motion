import type { Note } from './types';

export interface GroupedPage {
  pageKey: string;
  title: string;
  notes: Note[];
}

export interface HostNoteGroup {
  host: string;
  noteCount: number;
  pages: GroupedPage[];
}

export function getHostname(pageKey: string): string {
  try {
    return new URL(pageKey).hostname.replace(/^www\./i, '') || 'other';
  } catch {
    return 'other';
  }
}

export function groupNotesByHost(
  notesByPage: Record<string, Note[]>,
): HostNoteGroup[] {
  const pagesByHost = new Map<
    string,
    Array<GroupedPage & { mostRecentAt: number }>
  >();

  for (const [pageKey, pageNotes] of Object.entries(notesByPage)) {
    if (pageNotes.length === 0) continue;

    const sortedNotes = [...pageNotes].sort(
      (left, right) => left.createdAt - right.createdAt,
    );
    const latestNote = [...sortedNotes].reverse().find((note) => note.title.trim());
    const page = {
      pageKey,
      title: latestNote?.title ?? '',
      notes: sortedNotes,
      mostRecentAt: sortedNotes[sortedNotes.length - 1]?.createdAt ?? 0,
    };
    const host = getHostname(pageKey);
    const hostPages = pagesByHost.get(host) ?? [];
    hostPages.push(page);
    pagesByHost.set(host, hostPages);
  }

  return [...pagesByHost.entries()]
    .map(([host, pages]) => {
      pages.sort(
        (left, right) =>
          right.mostRecentAt - left.mostRecentAt ||
          left.pageKey.localeCompare(right.pageKey),
      );
      return {
        host,
        noteCount: pages.reduce((count, page) => count + page.notes.length, 0),
        pages: pages.map(({ pageKey, title, notes }) => ({
          pageKey,
          title,
          notes,
        })),
      };
    })
    .sort((left, right) => left.host.localeCompare(right.host));
}
