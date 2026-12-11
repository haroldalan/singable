import { defineConfig } from 'wxt';

/**
 * A test build to install beside (or instead of) the store version, for testing over days:
 * SK_TEST_BUILD=1 gives it its own Firefox add-on id and "(test)" in its name, so signing it
 * (unlisted, docs/development.md) never touches the published add-on. SK_TEST_VERSION sets its
 * version: each signed upload needs a new one (4.0.0.1, 4.0.0.2, ...).
 */
const TEST = process.env.SK_TEST_BUILD === '1';
const TEST_VERSION = process.env.SK_TEST_VERSION;
/** The name of dev and test builds: the English extName of public/_locales/en/messages.json. */
const STORE_NAME = 'Singable – K-pop & J-pop Romanized Lyrics for Spotify';

export default defineConfig({
  // `npm run dev` builds .output/chrome-mv3-dev and reloads it on every change; load that folder
  // unpacked in your own Chrome. WXT doesn't launch a browser of its own.
  webExt: { disabled: true },
  zip: {
    // The Firefox sources zip is built from this folder: never ship the signed-in test
    // browser profiles (.live, live-logs) or local probes and notes (.claude).
    // assets/: the README's images and video, not needed to build.
    // server/: the translation server, not part of the extension.
    excludeSources: ['.live/**', 'live-logs/**', '.claude/**', '.output/**', 'tools/probe/**', 'assets/**', '.env*', 'server/**'],
  },
  hooks: {
    // The toolbar button has no popup of its own: a click goes to Spotify, and only a Spotify
    // tab is given the popup (src/background/toolbar.ts). The popup's page is still built.
    'build:manifestGenerated': (_wxt, manifest) => {
      delete manifest.action?.default_popup;
    },
  },
  // Singable (formerly Spotify Karaoke). Updates land on the published listings by their ids
  // (the stores' ids, Firefox's gecko id below), not by name.
  manifest: ({ browser, mode }) => ({
    // The name and the store summary are in public/_locales (English, Indonesian, Spanish,
    // Brazilian Portuguese): the stores show each visitor their own language's. Firefox's
    // listing name is set on its dashboard, so its manifest says just "Singable". Dev kit and
    // test builds say so in chrome://extensions (see src/devkit/protocol.ts), in English.
    name: browser === 'firefox' || mode !== 'production' || TEST
      ? (browser === 'firefox' ? 'Singable' : STORE_NAME) + (mode === 'production' ? '' : ` (${mode})`) + (TEST ? ' (test)' : '')
      : '__MSG_extName__',
    ...(TEST && TEST_VERSION ? { version: TEST_VERSION } : {}),
    description: '__MSG_extDescription__',
    default_locale: 'en',
    permissions: ['storage', 'unlimitedStorage', 'declarativeNetRequestWithHostAccess', 'scripting'],
    host_permissions: [
      'https://open.spotify.com/*',
      'https://lrclib.net/*',
      'https://music.youtube.com/*',
      'https://translate.googleapis.com/*',
      // Japanese dictionary for kuromoji (romanization).
      'https://cdn.jsdelivr.net/*',
    ],
    icons: { 16: 'icon16.png', 48: 'icon48.png', 128: 'icon128.png' },
    commands: {
      'mode-original': { description: '__MSG_cmdOriginal__', suggested_key: { default: 'Alt+Shift+O' } },
      'mode-romanized': { description: '__MSG_cmdRomanized__', suggested_key: { default: 'Alt+Shift+R' } },
      'mode-translated': { description: '__MSG_cmdTranslated__', suggested_key: { default: 'Alt+Shift+T' } },
    },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              // The published add-on's id: this build updates it. A test build has its own.
              id: TEST ? 'spotify-karaoke-test@example.com' : 'spotify-karaoke@example.com',
              // Page-world content scripts (world: MAIN) need Firefox's MV3; 142 matches 3.1.6.
              strict_min_version: '142.0',
              // Lyrics on Spotify's page (website content) go to Google Translate and, for AI
              // translations, to the translation server: declared, not 'none' (PRIVACY_POLICY.md).
              data_collection_permissions: { required: ['websiteContent'] },
            },
          },
        }
      : {}),
  }),
});
