import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import type { CapturedSelection } from '../../utils/anchor';
import { sendRuntimeMessage } from '../../utils/messages';

const NOTE_LIMIT = 500;
const UI_WIDTH = 360;
const UI_CSS = `
  .pn-note-panel {
    box-sizing: border-box;
    width: min(${UI_WIDTH}px, calc(100vw - 16px));
    padding: 12px;
    border: 1px solid #d1d5db;
    border-radius: 10px;
    background: #fff;
    color: #111827;
    box-shadow: 0 8px 28px rgb(0 0 0 / 20%);
    font: 14px/1.4 system-ui, sans-serif;
  }
  .pn-note-form {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pn-note-input {
    box-sizing: border-box;
    min-width: 0;
    flex: 1;
    padding: 8px;
    border: 1px solid #9ca3af;
    border-radius: 6px;
    color: #111827;
    font: inherit;
  }
  .pn-note-button {
    padding: 7px 10px;
    border: 0;
    border-radius: 6px;
    background: #2563eb;
    color: #fff;
    font: inherit;
    cursor: pointer;
  }
  .pn-note-button:disabled {
    cursor: not-allowed;
    opacity: .5;
  }
  .pn-note-cancel {
    background: #e5e7eb;
    color: #111827;
  }
  .pn-note-counter {
    margin-top: 6px;
    color: #4b5563;
    text-align: right;
    font-size: 12px;
  }
  .pn-note-toast {
    margin-top: 8px;
    color: #b91c1c;
    font-size: 12px;
  }
  .pn-error-toast {
    box-sizing: border-box;
    max-width: min(360px, calc(100vw - 24px));
    padding: 10px 14px;
    border-radius: 8px;
    background: #991b1b;
    color: #fff;
    box-shadow: 0 4px 16px rgb(0 0 0 / 24%);
    font: 13px/1.4 system-ui, sans-serif;
  }
  .pn-note-tooltip {
    box-sizing: border-box;
    max-width: min(280px, calc(100vw - 16px));
    padding: 8px 10px;
    border: 1px solid #d1d5db;
    border-radius: 7px;
    background: #fff;
    color: #111827;
    box-shadow: 0 4px 16px rgb(0 0 0 / 20%);
    font: 13px/1.4 system-ui, sans-serif;
    overflow-wrap: anywhere;
  }
`;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Could not save this note.';
}

export async function showNoteInput(
  ctx: ContentScriptContext,
  capture: CapturedSelection,
  pageKey: string,
  title: string,
): Promise<void> {
  const range = window.getSelection()?.getRangeAt(0);
  const selectionRect = range?.getBoundingClientRect();
  const left = selectionRect?.left ?? 8;
  const belowSelection = (selectionRect?.bottom ?? 8) + 8;

  const ui = await createShadowRootUi(ctx, {
    name: 'pn-note-input',
    position: 'modal',
    anchor: document.body,
    zIndex: 2147483647,
    isolateEvents: true,
    css: UI_CSS,
    onMount: (container) => {
      container.style.pointerEvents = 'none';
      const panel = document.createElement('div');
      panel.className = 'pn-note-panel';
      panel.style.position = 'absolute';
      panel.style.pointerEvents = 'auto';

      const form = document.createElement('form');
      form.className = 'pn-note-form';

      const input = document.createElement('input');
      input.className = 'pn-note-input';
      input.type = 'text';
      input.placeholder = 'Add a note';
      input.setAttribute('aria-label', 'Note');

      const saveButton = document.createElement('button');
      saveButton.className = 'pn-note-button';
      saveButton.type = 'submit';
      saveButton.textContent = 'Save';

      const cancelButton = document.createElement('button');
      cancelButton.className = 'pn-note-button pn-note-cancel';
      cancelButton.type = 'button';
      cancelButton.textContent = 'Cancel';

      const counter = document.createElement('div');
      counter.className = 'pn-note-counter';
      counter.setAttribute('aria-live', 'polite');
      counter.textContent = `0/${NOTE_LIMIT}`;

      const toast = document.createElement('div');
      toast.className = 'pn-note-toast';
      toast.setAttribute('role', 'alert');
      toast.hidden = true;
      let saving = false;

      const updateCounter = () => {
        counter.textContent = `${input.value.length}/${NOTE_LIMIT}`;
        saveButton.disabled = input.value.length > NOTE_LIMIT;
      };

      const showToast = (message: string) => {
        toast.textContent = message;
        toast.hidden = false;
        ctx.setTimeout(() => {
          toast.hidden = true;
        }, 3000);
      };

      input.addEventListener('input', updateCounter);
      cancelButton.addEventListener('click', () => ui.remove());
      form.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          ui.remove();
        }
      });
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (saving || input.value.length > NOTE_LIMIT) {
          updateCounter();
          return;
        }

        saving = true;
        saveButton.disabled = true;
        void sendRuntimeMessage({
          type: 'SAVE_NOTE',
          pageKey,
          quote: capture.quote,
          prefix: capture.prefix,
          suffix: capture.suffix,
          note: input.value,
          title,
        })
          .then((response) => {
            if (!response.ok) {
              saving = false;
              showToast(response.error);
              updateCounter();
              return;
            }
            ui.remove();
          })
          .catch((error: unknown) => {
            saving = false;
            showToast(errorMessage(error));
            updateCounter();
          });
      });

      form.append(input, saveButton, cancelButton);
      panel.append(form, counter, toast);
      container.append(panel);
      const maxLeft = Math.max(8, window.innerWidth - panel.offsetWidth - 8);
      const maxTop = Math.max(8, window.innerHeight - panel.offsetHeight - 8);
      let top = belowSelection;
      if (top + panel.offsetHeight > window.innerHeight - 8) {
        top = (selectionRect?.top ?? belowSelection) - panel.offsetHeight - 8;
      }
      panel.style.left = `${Math.min(Math.max(8, left), maxLeft)}px`;
      panel.style.top = `${Math.min(Math.max(8, top), maxTop)}px`;
      input.focus();
      return panel;
    },
  });

  ui.shadowHost.setAttribute('data-pn-ui', '');
  ui.mount();
}

export async function showErrorToast(
  ctx: ContentScriptContext,
  message: string,
): Promise<void> {
  const ui = await createShadowRootUi(ctx, {
    name: 'pn-error-toast',
    position: 'inline',
    anchor: document.body,
    css: UI_CSS,
    append: (body, host) => {
      if (!(host instanceof HTMLElement)) {
        throw new TypeError('The toast UI host must be an HTMLElement.');
      }
      host.style.position = 'fixed';
      host.style.top = '12px';
      host.style.right = '12px';
      host.style.zIndex = '2147483647';
      host.style.pointerEvents = 'none';
      body.append(host);
    },
    onMount: (container) => {
      const toast = document.createElement('div');
      toast.className = 'pn-error-toast';
      toast.setAttribute('role', 'alert');
      toast.textContent = message;
      container.append(toast);
      return toast;
    },
  });

  ui.shadowHost.setAttribute('data-pn-ui', '');
  ui.mount();
  ctx.setTimeout(() => ui.remove(), 3000);
}

export async function showNoteTooltip(
  ctx: ContentScriptContext,
  anchor: HTMLElement,
  noteText: string,
): Promise<() => void> {
  const rect = anchor.getBoundingClientRect();
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - 280));
  const top = Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 80));
  const uniqueName = `pn-note-tooltip-${Math.random().toString(36).slice(2, 9)}`;

  const ui = await createShadowRootUi(ctx, {
    name: uniqueName,
    position: 'inline',
    anchor: document.body,
    css: UI_CSS,
    append: (body, host) => {
      if (!(host instanceof HTMLElement)) {
        throw new TypeError('The tooltip UI host must be an HTMLElement.');
      }
      host.style.position = 'fixed';
      host.style.left = `${left}px`;
      host.style.top = `${top}px`;
      host.style.zIndex = '2147483647';
      host.style.pointerEvents = 'none';
      body.append(host);
    },
    onMount: (container) => {
      const tooltip = document.createElement('div');
      tooltip.className = 'pn-note-tooltip';
      tooltip.textContent = noteText.trim() || 'No note text';
      container.append(tooltip);
      return tooltip;
    },
  });

  ui.shadowHost.setAttribute('data-pn-ui', '');
  ui.mount();
  return () => ui.remove();
}
