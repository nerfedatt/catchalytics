// Service worker. Its only job: when the dashboard asks, have open Poke'Catch tabs copy their save first, so the
// dashboard gets the latest one.

const GAME_TABS = ['https://pokecatch-online.app/*', 'https://*.pokecatch-online.app/*'];

async function refreshFromGameTabs(): Promise<void> {
  const tabs = await chrome.tabs.query({ url: GAME_TABS });
  await Promise.all(
    tabs.map((t) =>
      t.id === undefined ? null : chrome.tabs.sendMessage(t.id, { type: 'copy-save' }).catch(() => null /* tab still loading */),
    ),
  );
}

chrome.runtime.onMessage.addListener((msg: { type?: string }, _sender, reply: (r: { ok: boolean }) => void) => {
  if (msg?.type !== 'refresh') return false;
  refreshFromGameTabs().then(
    () => reply({ ok: true }),
    () => reply({ ok: false }),
  );
  return true; // async reply
});
