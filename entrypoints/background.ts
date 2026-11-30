import { browser } from 'wxt/browser';
import {
  addNote,
  deleteNote,
  deleteNotes,
  getAllNotes,
  getSettings,
  getNotesForPage,
  importNotes,
  updateNote,
  updateSettings,
  updateAllNoteColors,
} from '../utils/storage';
import {
  isMessage,
  sendTabMessage,
  type ErrorResponse,
  type Message,
  type MessageResponse,
} from '../utils/messages';
import { getPageKey } from '../utils/url';
import { validateImport } from '../utils/validate';

const SAVE_HIGHLIGHT_MENU_ID = 'save-highlight';

function toErrorResponse(error: unknown): ErrorResponse {
  return {
    ok: false,
    error:
      error instanceof Error ? error.message : 'An unexpected error occurred.',
  };
}

async function updateBadge(
  tabId: number | undefined,
  url: string,
  notes?: Awaited<ReturnType<typeof getNotesForPage>>,
): Promise<void> {
  if (tabId === undefined) return;

  try {
    const settings = await getSettings();
    if (!settings.showBadge) {
      await browser.action.setBadgeText({ tabId, text: '' });
      return;
    }

    const noteCount = notes?.length ?? (await getNotesForPage(url)).length;
    await browser.action.setBadgeText({
      tabId,
      text: noteCount === 0 ? '' : String(noteCount),
    });
  } catch (error) {
    console.error('Could not update the notes badge.', error);
  }
}

async function broadcastNotesChanged(pageKey: string): Promise<void> {
  try {
    const tabs = await browser.tabs.query({
      url: ['http://*/*', 'https://*/*'],
    });

    await Promise.all(
      tabs.map(async (tab) => {
        if (tab.id === undefined) return;
        try {
          await sendTabMessage(tab.id, { type: 'NOTES_CHANGED', pageKey });
        } catch (error) {
          console.debug(
            `Could not notify tab ${tab.id} that notes changed.`,
            error,
          );
        }
      }),
    );
  } catch (error) {
    console.error('Could not broadcast that notes changed.', error);
  }
}

async function updateBadgesForPages(pageKeys: string[]): Promise<void> {
  if (pageKeys.length === 0) return;

  try {
    const tabs = await browser.tabs.query({
      url: ['http://*/*', 'https://*/*'],
    });
    await Promise.all(
      tabs.map(async (tab) => {
        if (tab.id === undefined || !tab.url) return;
        if (pageKeys.includes(getPageKey(tab.url))) {
          await updateBadge(tab.id, tab.url);
        }
      }),
    );
  } catch (error) {
    console.error('Could not update badges after importing notes.', error);
  }
}

async function updateAllHttpBadges(): Promise<void> {
  try {
    const tabs = await browser.tabs.query({
      url: ['http://*/*', 'https://*/*'],
    });
    await Promise.all(
      tabs.map(async (tab) => {
        if (tab.id === undefined || !tab.url) return;
        await updateBadge(tab.id, tab.url);
      }),
    );
  } catch (error) {
    console.error('Could not update badges after changing settings.', error);
  }
}

async function handleMessage(
  message: Message,
  tabId: number | undefined,
): Promise<MessageResponse> {
  try {
    switch (message.type) {
      case 'SAVE_NOTE': {
        const settings = await getSettings();
        const result = await addNote(message.pageKey, {
          pageKey: message.pageKey,
          quote: message.quote,
          prefix: message.prefix,
          suffix: message.suffix,
          note: message.note,
          color: settings.highlightColor,
          title: message.title,
        });
        await updateBadge(tabId, message.pageKey);
        if (result.ok) await broadcastNotesChanged(message.pageKey);
        return result;
      }
      case 'UPDATE_NOTE': {
        const result = await updateNote(
          message.pageKey,
          message.noteId,
          message.note,
        );
        await updateBadge(tabId, message.pageKey);
        if (result.ok) await broadcastNotesChanged(message.pageKey);
        return result;
      }
      case 'DELETE_NOTE': {
        const result = await deleteNote(message.pageKey, message.noteId);
        if (result.ok) {
          if (tabId === undefined) {
            await updateBadgesForPages([message.pageKey]);
          } else {
            await updateBadge(tabId, message.pageKey);
          }
          await broadcastNotesChanged(message.pageKey);
        }
        return result;
      }
      case 'DELETE_NOTES': {
        const result = await deleteNotes(message.ids);
        if (result.ok) {
          await updateBadgesForPages(result.value);
          await Promise.all(
            result.value.map((pageKey) => broadcastNotesChanged(pageKey)),
          );
        }
        return result;
      }
      case 'PAGE_READY': {
        const notes = await getNotesForPage(message.pageKey);
        await updateBadge(tabId, message.pageKey, notes);
        return { ok: true, notes };
      }
      case 'EXPORT_NOTES':
        return {
          ok: true,
          file: {
            version: 1,
            exportedAt: Date.now(),
            notes: await getAllNotes(),
          },
        };
      case 'IMPORT_NOTES': {
        // Validate again at the write boundary before changing storage.
        const validation = validateImport({
          version: 1,
          exportedAt: Date.now(),
          notes: message.notes,
        });
        if (!validation.ok) {
          return { ok: false, error: validation.error };
        }

        const result = await importNotes(validation.notes);
        if (!result.ok) return { ok: false, error: result.error };
        await updateBadgesForPages(result.value.pageKeys);
        await Promise.all(
          result.value.pageKeys.map((pageKey) => broadcastNotesChanged(pageKey)),
        );
        return {
          ok: true,
          imported: result.value.imported,
          skipped: result.value.skipped,
        };
      }
      case 'GET_SETTINGS':
        return { ok: true, settings: await getSettings() };
      case 'UPDATE_SETTINGS': {
        if (!/^#[0-9a-f]{6}$/i.test(message.highlightColor)) {
          return { ok: false, error: 'Highlight color must be a #rrggbb value.' };
        }
        const settings = await getSettings();
        const result = await updateSettings({
          ...settings,
          highlightColor: message.highlightColor,
          showBadge: message.showBadge,
        });
        if (result.ok) {
          await updateAllHttpBadges();
          const colorResult = await updateAllNoteColors(message.highlightColor);
          if (colorResult.ok) {
            await Promise.all(
              colorResult.value.map((pageKey) => broadcastNotesChanged(pageKey)),
            );
          }
        }
        return result;
      }
      case 'CAPTURE_SELECTION':
        return {
          ok: false,
          error: 'CAPTURE_SELECTION is handled by the content script.',
        };
      case 'NOTES_CHANGED':
        return {
          ok: false,
          error: 'NOTES_CHANGED is sent to content scripts.',
        };
      case 'SCROLL_TO_NOTE':
        return {
          ok: false,
          error: 'SCROLL_TO_NOTE is handled by the content script.',
        };
    }
  } catch (error) {
    return toErrorResponse(error);
  }
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((rawMessage, sender, sendResponse) => {
    const response: Promise<MessageResponse> = isMessage(rawMessage)
      ? handleMessage(rawMessage, sender.tab?.id)
      : Promise.resolve({ ok: false, error: 'Unsupported message.' });

    void response.then(
      sendResponse,
      (error: unknown) => sendResponse(toErrorResponse(error)),
    );
    return true;
  });

  browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.create(
      {
        id: SAVE_HIGHLIGHT_MENU_ID,
        title: 'Save highlight',
        contexts: ['selection'],
      },
      () => {
        const error = browser.runtime.lastError;
        if (error) {
          console.error('Could not create the Save highlight menu.', error);
        }
      },
    );
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== SAVE_HIGHLIGHT_MENU_ID) return;
    if (tab?.id === undefined) {
      console.warn('Could not send CAPTURE_SELECTION: no tab was provided.');
      return;
    }

    void sendTabMessage(tab.id, { type: 'CAPTURE_SELECTION' })
      .then((response) => {
        if (!response.ok) {
          console.warn('The tab could not capture the selection.', response);
        }
      })
      .catch((error: unknown) => {
        console.warn('Could not send CAPTURE_SELECTION to the tab.', error);
      });
  });
});
