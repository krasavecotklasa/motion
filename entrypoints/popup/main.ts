import './style.css';
import { browser } from 'wxt/browser';
import {
  sendRuntimeMessage,
  sendTabMessage,
} from '../../utils/messages';
import { getPageKey } from '../../utils/url';
import type { Note } from '../../utils/types';
import { validateImport } from '../../utils/validate';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Popup root element was not found.');

app.innerHTML = `
  <header class="header">
    <div>
      <h1>Page Notes</h1>
      <p id="page-title" class="page-title"></p>
    </div>
  </header>
  <div class="data-actions">
    <button id="all-notes" class="button" type="button">All notes</button>
    <button id="export-json" class="button" type="button">Export notes</button>
    <button id="import-json" class="button" type="button">Import notes</button>
    <input id="import-file" type="file" accept="application/json,.json" hidden>
  </div>
  <label class="color-setting" for="highlight-color">
    <span>Highlight color</span>
    <input id="highlight-color" type="color" value="#ffdc00">
  </label>
  <label class="color-setting" for="show-badge">
    <span>Show notes count badge</span>
    <input id="show-badge" type="checkbox" checked>
  </label>
  <label class="search-label" for="search">Search notes</label>
  <input id="search" class="search" type="search" placeholder="Search quotes and notes">
  <p id="status" class="status" role="status" aria-live="polite">Loading notes…</p>
  <section id="notes" class="notes" aria-label="Saved notes"></section>
`;

const searchInput = app.querySelector<HTMLInputElement>('#search')!;
const status = app.querySelector<HTMLParagraphElement>('#status')!;
const notesContainer = app.querySelector<HTMLElement>('#notes')!;
const pageTitle = app.querySelector<HTMLParagraphElement>('#page-title')!;
const exportButton = app.querySelector<HTMLButtonElement>('#export-json')!;
const allNotesButton = app.querySelector<HTMLButtonElement>('#all-notes')!;
const importButton = app.querySelector<HTMLButtonElement>('#import-json')!;
const importFileInput = app.querySelector<HTMLInputElement>('#import-file')!;
const highlightColorInput =
  app.querySelector<HTMLInputElement>('#highlight-color')!;
const showBadgeInput =
  app.querySelector<HTMLInputElement>('#show-badge')!;

let notes: Note[] = [];
let currentPageKey = '';
let currentTabId: number | undefined;
let searchQuery = '';
let savedHighlightColor = highlightColorInput.value;
let savedShowBadge = showBadgeInput.checked;

function setStatus(message: string, isError = false): void {
  status.textContent = message;
  status.classList.toggle('status-error', isError);
  status.hidden = !message;
}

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

function renderNotes(): void {
  const normalizedQuery = searchQuery.trim().toLocaleLowerCase();
  const visibleNotes = notes.filter((note) =>
    `${note.quote}\n${note.note}`.toLocaleLowerCase().includes(normalizedQuery),
  );

  notesContainer.replaceChildren();
  if (visibleNotes.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent =
      notes.length === 0 ? 'No notes on this page yet.' : 'No matching notes.';
    notesContainer.append(empty);
    return;
  }

  for (const note of visibleNotes) {
    const card = document.createElement('article');
    card.className = 'note-card';

    const noteBody = document.createElement('div');
    noteBody.className = 'note-body';
    const noteLabel = document.createElement('span');
    noteLabel.className = 'section-label';
    noteLabel.textContent = 'Note';
    const noteText = document.createElement('p');
    noteText.className = 'note-text';
    noteText.textContent = note.note || 'No note text';
    noteBody.append(noteLabel, noteText);

    const contentSection = document.createElement('div');
    contentSection.className = 'content-section';
    const contentLabel = document.createElement('span');
    contentLabel.className = 'section-label';
    contentLabel.textContent = 'Highlighted content';
    const quote = document.createElement('blockquote');
    quote.className = 'note-quote';
    quote.textContent = note.quote;
    contentSection.append(contentLabel, quote);

    const date = document.createElement('time');
    date.className = 'note-date';
    const dateValue = new Date(note.createdAt);
    if (Number.isNaN(dateValue.getTime())) {
      date.textContent = 'Unknown date';
    } else {
      date.dateTime = dateValue.toISOString();
      date.textContent = dateValue.toLocaleString();
    }

    const actions = document.createElement('div');
    actions.className = 'note-actions';
    actions.append(
      createButton('Go to', 'button button-primary', () => {
        void goToNote(note);
      }),
      createButton('Edit', 'button', () => {
        showEditor(note, noteBody);
      }),
      createButton('Delete', 'button button-danger', () => {
        void deleteNote(note);
      }),
    );

    card.append(noteBody, contentSection, date, actions);
    notesContainer.append(card);
  }
}

function showEditor(note: Note, noteBody: HTMLElement): void {
  const form = document.createElement('form');
  form.className = 'edit-form';

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'edit-input';
  input.value = note.note;
  input.maxLength = 500;
  input.setAttribute('aria-label', 'Edit note');

  const counter = document.createElement('div');
  counter.className = 'edit-counter';
  counter.setAttribute('aria-live', 'polite');
  counter.textContent = `${input.value.length}/500`;

  const actions = document.createElement('div');
  actions.className = 'edit-actions';
  const saveButton = document.createElement('button');
  saveButton.type = 'submit';
  saveButton.className = 'button button-primary';
  saveButton.textContent = 'Save';
  const cancelButton = createButton('Cancel', 'button', renderNotes);
  actions.append(saveButton, cancelButton);

  input.addEventListener('input', () => {
    counter.textContent = `${input.value.length}/500`;
  });
  form.append(input, counter, actions);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void updateNote(note, input.value);
  });
  noteBody.replaceChildren(form);
  input.focus();
  input.select();
}

async function updateNote(note: Note, value: string): Promise<void> {
  try {
    if (value.length > 500) {
      setStatus('A note cannot exceed 500 characters.', true);
      return;
    }
    const response = await sendRuntimeMessage({
      type: 'UPDATE_NOTE',
      pageKey: currentPageKey,
      noteId: note.id,
      note: value,
    });
    if (!response.ok) {
      setStatus(response.error, true);
      return;
    }

    notes = notes.map((item) =>
      item.id === response.value.id ? response.value : item,
    );
    setStatus('Note updated.');
    renderNotes();
  } catch (error) {
    setStatus(errorMessage(error, 'Could not update the note.'), true);
  }
}

async function deleteNote(note: Note): Promise<void> {
  if (!window.confirm('Delete this note?')) return;

  try {
    const response = await sendRuntimeMessage({
      type: 'DELETE_NOTE',
      pageKey: currentPageKey,
      noteId: note.id,
    });
    if (!response.ok) {
      setStatus(response.error, true);
      return;
    }

    notes = notes.filter((item) => item.id !== note.id);
    setStatus('Note deleted.');
    renderNotes();
  } catch (error) {
    setStatus(errorMessage(error, 'Could not delete the note.'), true);
  }
}

async function goToNote(
  note: Note,
): Promise<void> {
  if (currentTabId === undefined) {
    setStatus('This page is not available. Reload the page and try again.', true);
    return;
  }

  try {
    const response = await sendTabMessage(currentTabId, {
      type: 'SCROLL_TO_NOTE',
      noteId: note.id,
    });
    if (!response.ok) {
      setStatus(response.error, true);
      return;
    }

    setStatus('');
  } catch {
    setStatus('Could not reach this page. Reload it and try again.', true);
  }
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function isHttpUrl(value: string): boolean {
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

async function loadActivePage(): Promise<void> {
  try {
    const [tab] = await browser.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (!tab?.url || !isHttpUrl(tab.url)) {
      searchInput.disabled = true;
      setStatus('Not available on this page');
      return;
    }

    if (tab.id === undefined) {
      setStatus('Could not identify the active tab.', true);
      return;
    }

    currentTabId = tab.id;
    currentPageKey = getPageKey(tab.url);
    pageTitle.textContent = tab.title ?? new URL(tab.url).hostname;

    const response = await sendRuntimeMessage({
      type: 'PAGE_READY',
      pageKey: currentPageKey,
    });
    if (!response.ok) {
      setStatus(response.error, true);
      return;
    }

    notes = response.notes;
    setStatus('');
    renderNotes();
  } catch (error) {
    setStatus(errorMessage(error, 'Could not load notes for this page.'), true);
  }
}

async function loadSettings(): Promise<void> {
  try {
    const response = await sendRuntimeMessage({ type: 'GET_SETTINGS' });
    if (!response.ok) {
      setStatus(response.error, true);
      return;
    }
    savedHighlightColor = response.settings.highlightColor;
    highlightColorInput.value = savedHighlightColor;
    savedShowBadge = response.settings.showBadge;
    showBadgeInput.checked = savedShowBadge;
  } catch (error) {
    setStatus(errorMessage(error, 'Could not load settings.'), true);
  }
}

async function refreshCurrentPageNotes(): Promise<void> {
  if (!currentPageKey) return;
  const response = await sendRuntimeMessage({
    type: 'PAGE_READY',
    pageKey: currentPageKey,
  });
  if (!response.ok) throw new Error(response.error);
  notes = response.notes;
  renderNotes();
}

async function exportJson(): Promise<void> {
  try {
    const response = await sendRuntimeMessage({ type: 'EXPORT_NOTES' });
    if (!response.ok) {
      setStatus(response.error, true);
      return;
    }

    const blob = new Blob([JSON.stringify(response.file, null, 2)], {
      type: 'application/json',
    });
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `page-notes-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    setStatus('Exported notes to JSON.');
  } catch (error) {
    setStatus(errorMessage(error, 'Could not export notes.'), true);
  }
}

async function importJson(): Promise<void> {
  const file = importFileInput.files?.[0];
  if (!file) return;

  try {
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setStatus('Invalid file', true);
      return;
    }

    const validation = validateImport(data);
    if (!validation.ok) {
      setStatus(validation.error, true);
      return;
    }

    const response = await sendRuntimeMessage({
      type: 'IMPORT_NOTES',
      notes: validation.notes,
    });
    if (!response.ok) {
      setStatus(response.error, true);
      return;
    }

    try {
      await refreshCurrentPageNotes();
    } catch (error) {
      console.error('Imported notes, but could not refresh the popup list.', error);
    }
    setStatus(`${response.imported} imported, ${response.skipped} skipped`);
  } catch (error) {
    setStatus(errorMessage(error, 'Could not import notes.'), true);
  } finally {
    importFileInput.value = '';
  }
}

searchInput.addEventListener('input', () => {
  searchQuery = searchInput.value;
  renderNotes();
});
exportButton.addEventListener('click', () => void exportJson());
allNotesButton.addEventListener('click', () => {
  void browser.tabs.create({
    url: browser.runtime.getURL('/all-notes.html'),
  }).catch((error: unknown) => {
    setStatus(errorMessage(error, 'Could not open all notes.'), true);
  });
});
importButton.addEventListener('click', () => importFileInput.click());
importFileInput.addEventListener('change', () => void importJson());
highlightColorInput.addEventListener('change', async () => {
  const requestedColor = highlightColorInput.value;
  try {
    const response = await sendRuntimeMessage({
      type: 'UPDATE_SETTINGS',
      highlightColor: requestedColor,
      showBadge: showBadgeInput.checked,
    });
    if (!response.ok) {
      highlightColorInput.value = savedHighlightColor;
      setStatus(response.error, true);
      return;
    }

    savedHighlightColor = response.value.highlightColor;
    savedShowBadge = response.value.showBadge;
    highlightColorInput.value = savedHighlightColor;
    showBadgeInput.checked = savedShowBadge;
    setStatus('Highlight color saved.');
  } catch (error) {
    highlightColorInput.value = savedHighlightColor;
    setStatus(errorMessage(error, 'Could not save highlight color.'), true);
  }
});

showBadgeInput.addEventListener('change', async () => {
  const requestedShowBadge = showBadgeInput.checked;
  try {
    const response = await sendRuntimeMessage({
      type: 'UPDATE_SETTINGS',
      highlightColor: savedHighlightColor,
      showBadge: requestedShowBadge,
    });
    if (!response.ok) {
      showBadgeInput.checked = savedShowBadge;
      setStatus(response.error, true);
      return;
    }

    savedHighlightColor = response.value.highlightColor;
    savedShowBadge = response.value.showBadge;
    showBadgeInput.checked = savedShowBadge;
    setStatus('Badge setting saved.');
  } catch (error) {
    showBadgeInput.checked = savedShowBadge;
    setStatus(errorMessage(error, 'Could not save badge setting.'), true);
  }
});

void loadActivePage();
void loadSettings();
