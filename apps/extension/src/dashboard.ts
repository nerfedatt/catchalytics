// Content script on the Catchalytics dashboard. Answers the page's window messages (same origin only) with the save
// the extension copied from Poke'Catch. The save goes to this page and nowhere else.

const PAGE = 'catchalytics-page';
const EXT = 'catchalytics-ext';

const post = (msg: Record<string, unknown>) => window.postMessage({ source: EXT, ...msg }, location.origin);

post({ type: 'hello' });

// Live readings (e.g. the Underground's floor and bag) reach an open dashboard as soon as the game's tab takes them.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.live) post({ type: 'live', live: changes.live.newValue ?? null });
});

window.addEventListener('message', async (e: MessageEvent) => {
  if (e.source !== window || e.origin !== location.origin || e.data?.source !== PAGE) return;
  // The extension was reloaded: this copy of the script is cut off until the tab is refreshed.
  if (!chrome.runtime?.id) return;
  if (e.data.type === 'ping') post({ type: 'hello' });
  if (e.data.type !== 'get-save') return;
  try {
    await chrome.runtime.sendMessage({ type: 'refresh' });
  } catch {
    /* worker asleep or no game tab: use the last copy */
  }
  const { save, live } = (await chrome.storage.local.get(['save', 'live'])) as { save?: { text: string; at: number }; live?: unknown };
  post({
    type: 'save',
    id: e.data.id,
    text: save?.text ?? null,
    at: save?.at ?? 0,
    live: live ?? null,
    error: save ? undefined : "No save yet: open Poke'Catch once in this browser with the extension on.",
  });
});
