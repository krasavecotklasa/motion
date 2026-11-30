export function getPageKey(url: string): string {
  const parsedUrl = new URL(url);
  parsedUrl.hash = '';
  parsedUrl.hostname = parsedUrl.hostname.replace(/^www\./i, '');

  for (const key of [...parsedUrl.searchParams.keys()]) {
    if (/^utm_/i.test(key) || /^(fbclid|gclid)$/i.test(key)) {
      parsedUrl.searchParams.delete(key);
    }
  }

  const pathname = parsedUrl.pathname.replace(/\/+$/, '');
  return `${parsedUrl.origin}${pathname}${parsedUrl.search}`;
}
