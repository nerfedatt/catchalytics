// Content script on Poke'Catch's page (isolated world). Read-only: it reads one localStorage key and copies it into the
// extension's own storage. It never writes the page's storage, never touches the login token (`sb-*-auth-token`),
// never runs code in the page, never clicks and never calls the game's servers.

const SAVE_KEY = 'gachamon-save-v1';

/** Copies the current save into the extension's storage. Returns whether there was one. */
async function copySave(): Promise<boolean> {
  const text = localStorage.getItem(SAVE_KEY);
  if (!text) return false;
  await chrome.storage.local.set({ save: { text, at: Date.now() } });
  return true;
}

void copySave();
// The game saves as you play: take a fresh copy whenever you leave the tab (e.g. to open the dashboard).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void copySave();
});

chrome.runtime.onMessage.addListener((msg: { type?: string }, _sender, reply: (r: { ok: boolean }) => void) => {
  if (msg?.type !== 'copy-save') return false;
  copySave().then(
    (ok) => reply({ ok }),
    () => reply({ ok: false }),
  );
  return true; // async reply
});
