import { ref } from 'vue';

// Talks to the Catchalytics browser extension, when it's installed. Its content script on this page answers
// window messages from this origin only. The save stays in this browser.
const PAGE = 'catchalytics-page';
const EXT = 'catchalytics-ext';

/** True once the extension has answered on this page. */
export const extensionPresent = ref(false);

export interface ExtensionSave {
  /** The raw `gachamon-save-v1` text, or null when the extension has none yet. */
  text: string | null;
  /** When the extension read it from the game's page (ms). */
  at: number;
  error?: string;
}

const fromExtension = (e: MessageEvent) => e.source === window && e.origin === location.origin && e.data?.source === EXT;

window.addEventListener('message', (e) => {
  if (fromExtension(e) && e.data.type === 'hello') extensionPresent.value = true;
});
window.postMessage({ source: PAGE, type: 'ping' }, location.origin);

/** Asks the extension for the latest save (it re-reads an open game tab first). Null when no extension answers. */
export function requestExtensionSave(timeout = 4000): Promise<ExtensionSave | null> {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const done = (v: ExtensionSave | null) => {
      clearTimeout(timer);
      window.removeEventListener('message', on);
      resolve(v);
    };
    const on = (e: MessageEvent) => {
      if (!fromExtension(e) || e.data.type !== 'save' || e.data.id !== id) return;
      extensionPresent.value = true;
      const { text, at, error } = e.data;
      done({ text: typeof text === 'string' ? text : null, at: Number(at) || 0, error: typeof error === 'string' ? error : undefined });
    };
    const timer = setTimeout(() => done(null), timeout);
    window.addEventListener('message', on);
    window.postMessage({ source: PAGE, type: 'get-save', id }, location.origin);
  });
}
