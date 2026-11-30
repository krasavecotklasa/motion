import { afterEach, describe, expect, it, vi } from 'vitest';
import { getTextIndex } from '../utils/anchor';

interface TestElement {
  nodeType: number;
  tagName: string;
  parentNode: TestElement | null;
  hasAttribute(name: string): boolean;
}

function createElement(
  tagName: string,
  parentNode: TestElement | null,
  attributes: string[] = [],
): TestElement {
  return {
    nodeType: 1,
    tagName,
    parentNode,
    hasAttribute: (name) => attributes.includes(name),
  };
}

function createText(data: string, parentNode: TestElement): Text {
  return {
    nodeType: 3,
    data,
    parentNode: parentNode as unknown as ParentNode,
  } as unknown as Text;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getTextIndex', () => {
  it('includes existing highlights but skips other extension UI', () => {
    const body = createElement('BODY', null);
    const highlight = createElement('MARK', body, [
      'data-note-id',
      'data-pn-ui',
    ]);
    const extensionUi = createElement('DIV', body, ['data-pn-ui']);
    const textNodes = [
      createText('highlighted quote', highlight),
      createText('extension controls', extensionUi),
      createText(' page text', body),
    ];
    let nextIndex = 0;

    vi.stubGlobal('Node', { ELEMENT_NODE: 1, TEXT_NODE: 3 });
    vi.stubGlobal('NodeFilter', { SHOW_TEXT: 4 });
    vi.stubGlobal('document', {
      createTreeWalker: () => ({
        nextNode: () => textNodes[nextIndex++] ?? null,
      }),
    });

    const index = getTextIndex(body as unknown as Node);

    expect(index.text).toBe('highlighted quote page text');
  });
});
