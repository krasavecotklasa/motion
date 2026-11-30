import './style.css';
import { browser } from 'wxt/browser';
import { sendRuntimeMessage } from '../../utils/messages';
import { groupNotesByHost, type HostNoteGroup } from '../../utils/group';
import { getNotesByPage } from '../../utils/storage';
import type { Note } from '../../utils/types';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('All notes root element was not found.');

const main = document.createElement('main');
main.className = 'all-notes';

const heading = document.createElement('h1');
heading.textContent = 'All notes';

const controls = document.createElement('div');
controls.className = 'controls';
const searchLabel = document.createElement('label');
searchLabel.htmlFor = 'search';
searchLabel.textContent = 'Search notes';
const searchInput = document.createElement('input');
searchInput.id = 'search';
searchInput.type = 'search';
searchInput.placeholder = 'Search quotes, notes, titles or websites';
searchInput.autocomplete = 'off';

const sortLabel = document.createElement('label');
sortLabel.htmlFor = 'sort';
sortLabel.textContent = 'Sort websites';
const sortSelect = document.createElement('select');
sortSelect.id = 'sort';
for (const [value, label] of [
  ['az', 'A-Z'],
  ['notes', 'Most notes'],
  ['recent', 'Most recent'],
]) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = label;
  sortSelect.append(option);
}

const errorMessage = document.createElement('p');
errorMessage.className = 'page-error';
errorMessage.setAttribute('role', 'alert');
errorMessage.hidden = true;

const emptyMessage = document.createElement('p');
emptyMessage.className = 'empty-message';
emptyMessage.textContent =
  'No notes yet. Select text on any page and right-click Save highlight';
emptyMessage.hidden = true;

const noResults = document.createElement('p');
noResults.className = 'empty-message';
noResults.textContent = 'No results';
noResults.hidden = true;

const hostList = document.createElement('div');
hostList.className = 'host-list';

controls.append(searchLabel, searchInput, sortLabel, sortSelect);
main.append(heading, controls, errorMessage, emptyMessage, noResults, hostList);
app.append(main);

let groups: HostNoteGroup[] = [];
let searchQuery = '';
let sortMode = 'az';
let loaded = false;
let loadFailed = false;
const noteErrors = new Map<string, string>();
const hostErrors = new Map<string, string>();

function createButton(
  label: string,
  className: string,
  onClick: () => void,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

function getPageLabel(pageKey: string, title: string): string {
  if (title.trim()) return title;
  try {
    return new URL(pageKey).pathname || '/';
  } catch {
    return pageKey;
  }
}

function getVisibleGroups(): HostNoteGroup[] {
  const query = searchQuery.trim().toLocaleLowerCase();
  const matchingGroups: HostNoteGroup[] = [];

  for (const group of groups) {
    const hostMatches = group.host.toLocaleLowerCase().includes(query);
    const pages = group.pages
      .map((page) => {
        const titleMatches = page.title.toLocaleLowerCase().includes(query);
        const notes =
          !query || hostMatches || titleMatches
            ? page.notes
            : page.notes.filter((note) =>
                `${note.quote}\n${note.note}`
                  .toLocaleLowerCase()
                  .includes(query),
              );
        return { ...page, notes };
      })
      .filter((page) => page.notes.length > 0);

    if (pages.length > 0) {
      matchingGroups.push({
        ...group,
        pages,
        noteCount: pages.reduce((count, page) => count + page.notes.length, 0),
      });
    }
  }

  return matchingGroups.sort((left, right) => {
    if (sortMode === 'notes') {
      return (
        right.noteCount - left.noteCount || left.host.localeCompare(right.host)
      );
    }
    if (sortMode === 'recent') {
      return (
        getMostRecentNoteTime(right) -
          getMostRecentNoteTime(left) || left.host.localeCompare(right.host)
      );
    }
    return left.host.localeCompare(right.host);
  });
}

function getMostRecentNoteTime(group: HostNoteGroup): number {
  return Math.max(
    0,
    ...group.pages.flatMap((page) =>
      page.notes.map((note) => note.createdAt),
    ),
  );
}

function createInlineError(message: string): HTMLParagraphElement {
  const error = document.createElement('p');
  error.className = 'inline-error';
  error.setAttribute('role', 'alert');
  error.textContent = message;
  return error;
}

function renderNote(
  pageKey: string,
  host: string,
  note: Note,
): HTMLElement {
  const card = document.createElement('article');
  card.className = 'note-card';

  const noteLabel = document.createElement('span');
  noteLabel.className = 'section-label';
  noteLabel.textContent = 'Note';

  const body = document.createElement('p');
  body.className = 'note-text';
  body.textContent = note.note || 'No note text';

  const contentSection = document.createElement('div');
  contentSection.className = 'content-section';
  const contentLabel = document.createElement('span');
  contentLabel.className = 'section-label';
  contentLabel.textContent = 'Highlighted content';
  const quote = document.createElement('blockquote');
  quote.className = 'note-quote';
  quote.textContent = note.quote;
  quote.title = note.quote;
  contentSection.append(contentLabel, quote);

  const noteMeta = document.createElement('div');
  noteMeta.className = 'note-meta';

  const date = document.createElement('time');
  date.className = 'note-date';
  const dateValue = new Date(note.createdAt);
  if (Number.isNaN(dateValue.getTime())) {
    date.textContent = 'Unknown date';
  } else {
    date.dateTime = dateValue.toISOString();
    date.textContent = dateValue.toLocaleString();
  }
  noteMeta.append(date);

  const actions = document.createElement('div');
  actions.className = 'note-actions';
  actions.append(
    createButton('Open page', 'button', () => {
      void openPage(pageKey, note.id);
    }),
    createButton('Delete', 'button button-danger', () => {
      void deleteOne(pageKey, host, note.id);
    }),
  );

  card.append(noteLabel, body, contentSection, noteMeta, actions);
  const error = noteErrors.get(note.id);
  if (error) card.append(createInlineError(error));
  return card;
}

function render(): void {
  loaded = true;
  const visibleGroups = getVisibleGroups();
  hostList.replaceChildren();

  errorMessage.hidden = !loadFailed;
  emptyMessage.hidden = groups.length !== 0 || loadFailed;
  noResults.hidden =
    groups.length === 0 || visibleGroups.length !== 0 || loadFailed;
  if (groups.length === 0 || visibleGroups.length === 0) return;

  for (const group of visibleGroups) {
    const section = document.createElement('details');
    section.className = 'host-section';
    section.open = true;

    const summary = document.createElement('summary');
    const hostHeading = document.createElement('span');
    hostHeading.className = 'host-name';
    hostHeading.textContent = group.host;
    const count = document.createElement('span');
    count.className = 'host-count';
    count.textContent = `${group.noteCount} ${
      group.noteCount === 1 ? 'note' : 'notes'
    }`;
    summary.append(hostHeading, count);

    const hostActions = document.createElement('div');
    hostActions.className = 'host-actions';
    hostActions.append(
      createButton('Delete all', 'button button-danger', () => {
        void deleteHostNotes(group);
      }),
    );
    const hostError = hostErrors.get(group.host);
    if (hostError) hostActions.append(createInlineError(hostError));

    section.append(summary, hostActions);
    for (const page of group.pages) {
      const pageSection = document.createElement('section');
      pageSection.className = 'page-section';
      const pageHeading = document.createElement('h2');
      pageHeading.textContent = getPageLabel(page.pageKey, page.title);
      pageSection.append(pageHeading);

      const notes = document.createElement('div');
      notes.className = 'page-notes';
      for (const note of page.notes) {
        notes.append(renderNote(page.pageKey, group.host, note));
      }
      pageSection.append(notes);
      section.append(pageSection);
    }
    hostList.append(section);
  }
}

async function loadNotes(): Promise<void> {
  try {
    groups = groupNotesByHost(await getNotesByPage());
    loadFailed = false;
    errorMessage.textContent = '';
  } catch (error) {
    loadFailed = true;
    errorMessage.textContent =
      error instanceof Error ? error.message : 'Could not load saved notes.';
  }
  render();
}

async function openPage(pageKey: string, noteId: string): Promise<void> {
  try {
    await browser.tabs.create({ url: pageKey });
    noteErrors.delete(noteId);
  } catch (error) {
    noteErrors.set(
      noteId,
      error instanceof Error ? error.message : 'Could not open this page.',
    );
  }
  render();
}

async function deleteOne(
  pageKey: string,
  host: string,
  noteId: string,
): Promise<void> {
  try {
    const response = await sendRuntimeMessage({
      type: 'DELETE_NOTE',
      pageKey,
      noteId,
    });
    if (!response.ok) {
      noteErrors.set(noteId, response.error);
      render();
      return;
    }
    noteErrors.delete(noteId);
    hostErrors.delete(host);
  } catch (error) {
    noteErrors.set(
      noteId,
      error instanceof Error ? error.message : 'Could not delete this note.',
    );
    render();
  }
}

async function deleteHostNotes(group: HostNoteGroup): Promise<void> {
  if (!window.confirm(`Delete all ${group.noteCount} notes from ${group.host}?`)) {
    return;
  }

  try {
    const ids = group.pages.flatMap((page) => page.notes.map((note) => note.id));
    const response = await sendRuntimeMessage({ type: 'DELETE_NOTES', ids });
    if (!response.ok) {
      hostErrors.set(group.host, response.error);
      render();
      return;
    }
    hostErrors.delete(group.host);
    for (const id of ids) noteErrors.delete(id);
  } catch (error) {
    hostErrors.set(
      group.host,
      error instanceof Error ? error.message : 'Could not delete these notes.',
    );
    render();
  }
}

searchInput.addEventListener('input', () => {
  searchQuery = searchInput.value;
  render();
});
sortSelect.addEventListener('change', () => {
  sortMode = sortSelect.value;
  render();
});

browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.notes) void loadNotes();
});

void loadNotes();
