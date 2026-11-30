import type { Note } from './types';

const MAX_QUOTE_LENGTH = 1000;
const CONTEXT_LENGTH = 32;
const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT']);

export interface TextOffset {
  textNode: Text;
  offsetInNode: number;
}

export interface TextIndex {
  text: string;
  offsets: TextOffset[];
}

export type CaptureSelectionErrorCode =
  | 'no-selection'
  | 'collapsed'
  | 'whitespace'
  | 'too-long'
  | 'inside-editable'
  | 'outside-page'
  | 'unindexable'
  | 'capture-failed';

export interface CaptureSelectionError {
  ok: false;
  error: {
    code: CaptureSelectionErrorCode;
    message: string;
  };
}

export interface CapturedSelection {
  ok: true;
  quote: string;
  prefix: string;
  suffix: string;
}

export type CaptureSelectionResult =
  | CapturedSelection
  | CaptureSelectionError;

function isSkippedTextNode(
  textNode: Text,
  root: Node,
  includeHighlights = false,
): boolean {
  let ancestor = textNode.parentNode;

  while (ancestor) {
    if (ancestor.nodeType === Node.ELEMENT_NODE) {
      const element = ancestor as Element;
      const isExistingHighlight =
        includeHighlights &&
        element.tagName === 'MARK' &&
        element.hasAttribute('data-note-id');
      if (
        SKIPPED_TAGS.has(element.tagName) ||
        (element.hasAttribute('data-pn-ui') && !isExistingHighlight)
      ) {
        return true;
      }
    }

    if (ancestor === root) break;
    ancestor = ancestor.parentNode;
  }

  return false;
}

export function getTextIndex(root: Node): TextIndex {
  const textParts: string[] = [];
  const offsets: TextOffset[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();

  while (node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const textNode = node as Text;
      if (!isSkippedTextNode(textNode, root, true)) {
        const value = textNode.data;
        textParts.push(value);
        for (let offsetInNode = 0; offsetInNode < value.length; offsetInNode++) {
          offsets.push({ textNode, offsetInNode });
        }
      }
    }
    node = walker.nextNode();
  }

  return { text: textParts.join(''), offsets };
}

function matchingPrefixLength(
  text: string,
  start: number,
  prefix: string,
): number {
  let length = 0;
  while (
    length < start &&
    length < prefix.length &&
    text[start - length - 1] === prefix[prefix.length - length - 1]
  ) {
    length++;
  }
  return length;
}

function matchingSuffixLength(
  text: string,
  end: number,
  suffix: string,
): number {
  let length = 0;
  while (
    end + length < text.length &&
    length < suffix.length &&
    text[end + length] === suffix[length]
  ) {
    length++;
  }
  return length;
}

export function findRange(note: Note): Range | null {
  if (!note.quote) return null;

  const index = getTextIndex(document.body);
  let searchFrom = 0;
  let bestStart = -1;
  let bestScore = -1;

  while (searchFrom < index.text.length) {
    const start = index.text.indexOf(note.quote, searchFrom);
    if (start === -1) break;

    const end = start + note.quote.length;
    const score =
      matchingPrefixLength(index.text, start, note.prefix) +
      matchingSuffixLength(index.text, end, note.suffix);

    if (score > bestScore) {
      bestStart = start;
      bestScore = score;
    }
    searchFrom = start + 1;
  }

  if (bestStart === -1) return null;

  const startPoint = index.offsets[bestStart];
  const endPoint = index.offsets[bestStart + note.quote.length - 1];
  if (!startPoint || !endPoint) return null;

  try {
    const range = document.createRange();
    range.setStart(startPoint.textNode, startPoint.offsetInNode);
    range.setEnd(endPoint.textNode, endPoint.offsetInNode + 1);
    return range;
  } catch {
    return null;
  }
}

export function paintHighlight(
  range: Range,
  noteId: string,
  color: string,
): HTMLElement[] {
  const commonAncestor = range.commonAncestorContainer;
  const root =
    commonAncestor.nodeType === Node.TEXT_NODE
      ? commonAncestor.parentNode
      : commonAncestor;
  if (!root) return [];

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const fragments: Array<{ node: Text; start: number; end: number }> = [];
  let current = walker.nextNode();

  while (current) {
    if (current.nodeType === Node.TEXT_NODE) {
      const node = current as Text;
      if (
        !isSkippedTextNode(node, root, true) &&
        range.intersectsNode(node)
      ) {
        const start = node === range.startContainer ? range.startOffset : 0;
        const end = node === range.endContainer ? range.endOffset : node.length;
        if (start < end) fragments.push({ node, start, end });
      }
    }
    current = walker.nextNode();
  }

  const marks: HTMLElement[] = [];
  for (let index = fragments.length - 1; index >= 0; index--) {
    const fragment = fragments[index];
    if (!fragment) continue;

    const originalLength = fragment.node.length;
    const selected =
      fragment.start === 0
        ? fragment.node
        : fragment.node.splitText(fragment.start);
    if (fragment.end < originalLength) {
      selected.splitText(fragment.end - fragment.start);
    }

    const parent = selected.parentNode;
    if (!parent) continue;

    const mark = document.createElement('mark');
    mark.setAttribute('data-note-id', noteId);
    mark.setAttribute('data-pn-ui', '');
    mark.style.backgroundColor = color;
    mark.style.cursor = 'help';
    parent.insertBefore(mark, selected);
    mark.append(selected);
    marks.push(mark);
  }

  return marks.reverse();
}

export function removeHighlight(noteId: string): void {
  const highlights = document.querySelectorAll('mark[data-note-id]');

  for (const highlight of highlights) {
    if (highlight.getAttribute('data-note-id') !== noteId) continue;

    const parent = highlight.parentNode;
    if (!parent) continue;

    while (highlight.firstChild) {
      parent.insertBefore(highlight.firstChild, highlight);
    }
    parent.removeChild(highlight);
    parent.normalize();
  }
}

function selectionError(
  code: CaptureSelectionErrorCode,
  message: string,
): CaptureSelectionError {
  return { ok: false, error: { code, message } };
}

function isInsideEditable(node: Node): boolean {
  let element =
    node.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : node.parentElement;

  while (element) {
    if (element.matches('input, textarea')) return true;
    if (element.hasAttribute('contenteditable')) {
      return element instanceof HTMLElement && element.isContentEditable;
    }
    element = element.parentElement;
  }

  return false;
}

function selectionTouchesEditable(range: Range, root: HTMLElement): boolean {
  const editableElements = root.querySelectorAll(
    'input, textarea, [contenteditable]',
  );

  for (const element of editableElements) {
    const isEditableControl = element.matches('input, textarea');
    const isEditableRegion =
      element instanceof HTMLElement && element.isContentEditable;

    if ((isEditableControl || isEditableRegion) && range.intersectsNode(element)) {
      return true;
    }
  }

  return false;
}

function getStartOffsets(index: TextIndex): Map<Text, number> {
  const starts = new Map<Text, number>();
  for (let indexOffset = 0; indexOffset < index.offsets.length; indexOffset++) {
    const point = index.offsets[indexOffset];
    if (point?.offsetInNode === 0) {
      starts.set(point.textNode, indexOffset);
    }
  }
  return starts;
}

function getTextOffset(
  index: TextIndex,
  starts: Map<Text, number>,
  container: Node,
  offset: number,
): number {
  if (container.nodeType === Node.TEXT_NODE) {
    const textNode = container as Text;
    const textStart = starts.get(textNode);
    if (textStart !== undefined) {
      return textStart + Math.min(offset, textNode.length);
    }
  }

  const boundary = document.createRange();
  boundary.setStart(container, offset);
  boundary.collapse(true);

  for (let indexOffset = 0; indexOffset < index.offsets.length; indexOffset++) {
    const point = index.offsets[indexOffset];
    if (!point || point.offsetInNode !== 0) continue;

    const textStart = document.createRange();
    textStart.setStart(point.textNode, 0);
    textStart.collapse(true);
    if (
      boundary.compareBoundaryPoints(Range.START_TO_START, textStart) <= 0
    ) {
      return indexOffset;
    }
  }

  return index.text.length;
}

export function captureSelection(): CaptureSelectionResult {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) {
    return selectionError('no-selection', 'Select some text first');
  }
  if (selection.isCollapsed) {
    return selectionError('collapsed', 'Select some text first');
  }

  const selectedText = selection.toString();
  if (!selectedText.trim()) {
    return selectionError('whitespace', 'Select some text first');
  }
  if (selectedText.length > MAX_QUOTE_LENGTH) {
    return selectionError(
      'too-long',
      `The selection exceeds ${MAX_QUOTE_LENGTH} characters.`,
    );
  }

  const range = selection.getRangeAt(0);
  const root = document.body;
  if (
    !root.contains(range.startContainer) ||
    !root.contains(range.endContainer)
  ) {
    return selectionError(
      'outside-page',
      'The selection is outside the page content.',
    );
  }
  if (
    isInsideEditable(range.startContainer) ||
    isInsideEditable(range.endContainer) ||
    selectionTouchesEditable(range, root)
  ) {
    return selectionError(
      'inside-editable',
      'Text inside inputs and editable regions cannot be captured.',
    );
  }

  try {
    const textIndex = getTextIndex(root);
    const starts = getStartOffsets(textIndex);
    const start = getTextOffset(
      textIndex,
      starts,
      range.startContainer,
      range.startOffset,
    );
    const end = getTextOffset(
      textIndex,
      starts,
      range.endContainer,
      range.endOffset,
    );
    const quote = textIndex.text.slice(start, end);

    if (quote !== selectedText) {
      return selectionError(
        'unindexable',
        'The selection includes text that is not part of the page index.',
      );
    }

    return {
      ok: true,
      quote,
      prefix: textIndex.text.slice(Math.max(0, start - CONTEXT_LENGTH), start),
      suffix: textIndex.text.slice(end, end + CONTEXT_LENGTH),
    };
  } catch {
    return selectionError(
      'capture-failed',
      'The selected text could not be mapped to page text.',
    );
  }
}
