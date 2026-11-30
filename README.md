# Page Notes

Page Notes is a WXT-based browser extension for Chrome and Firefox. It lets you highlight text on web pages, attach optional notes, restore highlights on later visits, and manage or export all saved notes locally.

## Features

- Select text and save a highlight with an optional note.
- Restore highlights when a page is reopened.
- Hover over a highlight to read its note.
- Search, edit, delete, and scroll to notes from the popup.
- Show or hide the notes count on the extension badge.
- Choose the default highlight color.
- Export all notes to JSON and import notes on another device.

## Demo
There's a demo video in the /demo directory.

## Installation

### Chrome

1. Run `npm install`.
2. Run `npm run build`.
3. Open `chrome://extensions`.
4. Enable Developer mode.
5. Choose **Load unpacked** and select `.output/chrome-mv3`.

### Firefox

1. Run `npm install`.
2. Run `npm run build:firefox`.
3. Open `about:debugging#/runtime/this-firefox`.
4. Choose **Load Temporary Add-on**.
5. Select any file in `.output/firefox-mv2` or `.output/firefox-mv3`, depending on the generated build.

For development, run `npm run dev` in Chrome or `npm run dev:firefox` in Firefox.

## Technologies

- **WXT** generates the browser extension entry points and manifests.
- **TypeScript** provides the shared message, storage, and anchor types.
- **Web Extensions APIs** provide context menus, popup UI, storage, badges, and content scripts.

## Permissions

| Permission | Purpose |
| --- | --- |
| `activeTab` | Read the current tab URL for the popup without requesting broad navigation access. |
| `contextMenus` | Add the "Save highlight" selection menu item. |
| `storage` | Persist notes locally and settings in extension storage. |

The content script runs only on `http://` and `https://` pages. The extension makes no network requests.

## Storage

Notes use `local:notes`, settings use `sync:settings`, and `local:schemaVersion` records the storage format version.