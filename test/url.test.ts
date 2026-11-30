import { describe, expect, it } from 'vitest';
import { getPageKey } from '../utils/url';

describe('getPageKey', () => {
  it('normalizes hashes, www, tracking parameters, and trailing slashes', () => {
    expect(
      getPageKey(
        'https://www.example.com/articles/hello/?utm_source=newsletter&id=5&fbclid=test#section',
      ),
    ).toBe('https://example.com/articles/hello?id=5');
  });

  it('keeps content-identifying query parameters', () => {
    expect(getPageKey('https://example.com/post?id=5#g')).toBe(
      'https://example.com/post?id=5',
    );
  });
});
