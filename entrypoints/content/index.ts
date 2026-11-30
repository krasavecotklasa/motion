import { browser } from 'wxt/browser';
import {
  captureSelection,
  findRange,
  paintHighlight,
  removeHighlight,
} from '../../utils/anchor';
import { getPageKey } from '../../utils/url';
import {
  isMessage,
  sendRuntimeMessage,
  type CaptureSelectionMessage,
  type ErrorResponse,
  type MessageResponseFor,
} from '../../utils/messages';
import type { Note } from '../../utils/types';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import {
  showErrorToast,
  showNoteInput,
  showNoteTooltip,
} from './ui';

type CaptureResponse = MessageResponseFor<CaptureSelectionMessage>;
const RETRY_DELAY = 500;
const RETRY_WINDOW = 10_000;

function errorResponse(error: unknown): ErrorResponse {
  return {
    ok: false,
    error: error instanceof Error ? error.message : 'Could not capture selection.',
  };
}

function isUiMutation(record: MutationRecord): boolean {
  const isWithinUi = (node: Node): boolean => {
    const element =
      node.nodeType === Node.ELEMENT_NODE
        ? (node as Element)
        : node.parentElement;
    return element ? element.closest('[data-pn-ui]') !== null : false;
  };

  if (isWithinUi(record.target)) return true;
  const changedNodes = [...record.addedNodes, ...record.removedNodes];
  return changedNodes.length > 0 && changedNodes.every(isWithinUi);
}

async function handleCaptureSelection(
  ctx: ContentScriptContext,
  pageKey: string,
): Promise<CaptureResponse> {
  const capture = captureSelection();
  if (!capture.ok) {
    try {
      await showErrorToast(ctx, capture.error.message);
    } catch (error) {
      console.error('Could not display the selection error toast.', error);
    }
    return { ok: false, error: capture.error.message };
  }

  try {
    await showNoteInput(ctx, capture, pageKey, document.title);
    return { ok: true, selection: capture.quote };
  } catch (error) {
    const response = errorResponse(error);
    try {
      await showErrorToast(ctx, response.error);
    } catch (toastError) {
      console.error('Could not display the note input error toast.', toastError);
    }
    return response;
  }
}

function addTooltip(
  ctx: ContentScriptContext,
  mark: HTMLElement,
  text: string,
  activeTooltips: Set<() => void>,
): void {
  let generation = 0;
  let removeTooltip: (() => void) | undefined;
  const tooltipText = text.trim() || 'No note text';
  mark.setAttribute('title', tooltipText);

  const clearTooltip = () => {
    generation++;
    if (removeTooltip) {
      activeTooltips.delete(removeTooltip);
      removeTooltip();
      removeTooltip = undefined;
    }
  };

  const showTooltip = () => {
    const currentGeneration = ++generation;
    void showNoteTooltip(ctx, mark, tooltipText)
      .then((remove) => {
        if (currentGeneration !== generation || !mark.isConnected) {
          remove();
          return;
        }
        removeTooltip = remove;
        activeTooltips.add(remove);
      })
      .catch((error: unknown) => {
        console.error('Could not show the note tooltip.', error);
      });
  };

  mark.addEventListener('pointerenter', showTooltip);
  mark.addEventListener('pointerleave', clearTooltip);
}

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  main(ctx) {
    let pageKey = getPageKey(location.href);
    const renderedIds = new Set<string>();
    const knownNotes = new Map<string, Note>();
    const unanchoredNotes = new Map<string, Note>();
    const activeTooltips = new Set<() => void>();
    let retryObserver: MutationObserver | undefined;
    let retryDebounce: number | undefined;
    let retryDeadline: number | undefined;
    let syncGeneration = 0;

    const stopRetryObserver = () => {
      retryObserver?.disconnect();
      retryObserver = undefined;
      if (retryDebounce !== undefined) {
        clearTimeout(retryDebounce);
        retryDebounce = undefined;
      }
      if (retryDeadline !== undefined) {
        clearTimeout(retryDeadline);
        retryDeadline = undefined;
      }
    };

    const clearHighlights = () => {
      stopRetryObserver();
      for (const removeTooltip of activeTooltips) removeTooltip();
      activeTooltips.clear();
      for (const noteId of renderedIds) removeHighlight(noteId);
      renderedIds.clear();
      knownNotes.clear();
      unanchoredNotes.clear();
    };

    const paintNote = (note: Note, range: Range): boolean => {
      const marks = paintHighlight(range, note.id, note.color);
      if (marks.length === 0) return false;

      renderedIds.add(note.id);
      for (const mark of marks) {
        addTooltip(ctx, mark, note.note, activeTooltips);
      }
      return true;
    };

    const retryPendingNotes = () => {
      const matches: Array<{ note: Note; range: Range }> = [];
      for (const [noteId, note] of unanchoredNotes) {
        const range = findRange(note);
        if (range) {
          unanchoredNotes.delete(noteId);
          matches.push({ note, range });
        }
      }

      for (const { note, range } of matches) {
        if (!paintNote(note, range)) unanchoredNotes.set(note.id, note);
      }
      if (unanchoredNotes.size === 0) stopRetryObserver();
    };

    const startRetryObserver = () => {
      stopRetryObserver();
      if (unanchoredNotes.size === 0 || !document.body) return;

      const deadline = Date.now() + RETRY_WINDOW;
      retryObserver = new MutationObserver((records) => {
        if (records.every(isUiMutation)) return;
        if (retryDebounce !== undefined) clearTimeout(retryDebounce);
        retryDebounce = ctx.setTimeout(() => {
          retryDebounce = undefined;
          if (Date.now() >= deadline) {
            stopRetryObserver();
            return;
          }
          try {
            retryPendingNotes();
          } catch (error) {
            console.error('Could not retry unanchored notes.', error);
            stopRetryObserver();
          }
        }, RETRY_DELAY);
      });

      try {
        retryObserver.observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true,
        });
        retryDeadline = ctx.setTimeout(stopRetryObserver, RETRY_WINDOW);
      } catch (error) {
        console.error('Could not observe page changes for note retries.', error);
        stopRetryObserver();
      }
    };

    const restoreHighlights = (notes: Note[]) => {
      clearHighlights();
      if (notes.length === 0) return;

      for (const note of notes) knownNotes.set(note.id, note);

      const matches: Array<{ note: Note; range: Range }> = [];
      for (const note of notes) {
        const range = findRange(note);
        if (range) matches.push({ note, range });
        else unanchoredNotes.set(note.id, note);
      }

      for (const { note, range } of matches) {
        if (!paintNote(note, range)) unanchoredNotes.set(note.id, note);
      }
      startRetryObserver();
    };

    const syncNotes = async (
      targetPageKey: string,
    ): Promise<{ ok: true } | ErrorResponse> => {
      const requestGeneration = ++syncGeneration;
      const response = await sendRuntimeMessage({
        type: 'PAGE_READY',
        pageKey: targetPageKey,
      });
      if (requestGeneration !== syncGeneration || targetPageKey !== pageKey) {
        return { ok: true };
      }
      if (!response.ok) return response;
      restoreHighlights(response.notes);
      return { ok: true };
    };

    const scrollToNote = (
      noteId: string,
    ): { ok: true; found: boolean } => {
      let marks = Array.from(
        document.querySelectorAll('mark[data-note-id]'),
      ).filter(
        (mark): mark is HTMLElement =>
          mark instanceof HTMLElement &&
          mark.getAttribute('data-note-id') === noteId,
      );

      if (marks.length === 0) {
        const note = knownNotes.get(noteId);
        const range = note ? findRange(note) : null;
        if (!note || !range || !paintNote(note, range)) {
          return { ok: true, found: false };
        }
        unanchoredNotes.delete(noteId);
        if (unanchoredNotes.size === 0) stopRetryObserver();
        marks = Array.from(
          document.querySelectorAll('mark[data-note-id]'),
        ).filter(
          (mark): mark is HTMLElement =>
            mark instanceof HTMLElement &&
            mark.getAttribute('data-note-id') === noteId,
        );
      }

      const firstMark = marks[0];
      if (!firstMark) return { ok: true, found: false };
      firstMark.scrollIntoView({ behavior: 'smooth', block: 'center' });

      for (const mark of marks) {
        const originalColor = mark.style.backgroundColor;
        mark.style.transition = 'background-color 150ms ease-in-out';
        mark.style.backgroundColor = 'rgba(255, 145, 0, 0.8)';
        ctx.setTimeout(() => {
          if (!mark.isConnected) return;
          mark.style.backgroundColor = originalColor;
          mark.style.removeProperty('transition');
        }, 900);
      }
      return { ok: true, found: true };
    };

    const onMessage = (
      rawMessage: unknown,
      _sender: unknown,
      sendResponse: (response?: unknown) => void,
    ) => {
      if (!isMessage(rawMessage)) return;

      if (rawMessage.type === 'CAPTURE_SELECTION') {
        void handleCaptureSelection(ctx, pageKey).then(
          sendResponse,
          (error: unknown) => sendResponse(errorResponse(error)),
        );
        return true;
      }

      if (rawMessage.type === 'SCROLL_TO_NOTE') {
        sendResponse(scrollToNote(rawMessage.noteId));
        return;
      }

      if (rawMessage.type === 'NOTES_CHANGED') {
        if (rawMessage.pageKey !== pageKey) {
          sendResponse({ ok: true });
          return;
        }

        void syncNotes(pageKey).then(
          (response) => sendResponse(response.ok ? { ok: true } : response),
          (error: unknown) => sendResponse(errorResponse(error)),
        );
        return true;
      }
    };

    browser.runtime.onMessage.addListener(onMessage);
    ctx.onInvalidated(() => {
      browser.runtime.onMessage.removeListener(onMessage);
      clearHighlights();
    });

    ctx.addEventListener(window, 'wxt:locationchange', () => {
      const nextPageKey = getPageKey(location.href);
      if (nextPageKey === pageKey) return;

      pageKey = nextPageKey;
      clearHighlights();
      void syncNotes(pageKey).then(
        (response) => {
          if (!response.ok) {
            console.error('Could not load notes for this page.', response.error);
          }
        },
        (error: unknown) => {
          console.error('Could not reload notes after navigation.', error);
        },
      );
    });

    void syncNotes(pageKey).then(
      (response) => {
        if (!response.ok) {
          console.error('Could not load notes for this page.', response.error);
        }
      },
      (error: unknown) => {
        console.error('Could not notify the background that the page is ready.', error);
      },
    );
  },
});
