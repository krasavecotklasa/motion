import { defineConfig } from 'wxt';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  manifest: {
    name: 'Page Notes',
    description: 'Highlight text on pages and attach private local notes.',
    permissions: ['activeTab', 'contextMenus', 'storage'],
  },
});
