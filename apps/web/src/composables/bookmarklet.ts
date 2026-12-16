// A Safari bookmark that copies the save from Poke'Catch's page, for phones where the extension can't run. Like the
// extension it is read-only: it reads one localStorage key (the save, never the login token) and shows a Copy button.
// The function below runs on the game's page, so it must not use anything from outside its own body.

function copySave() {
  const old = document.getElementById('catchalytics-copy');
  if (old) old.remove();
  const text = localStorage.getItem('gachamon-save-v1');
  if (!text) {
    alert("Catchalytics: no Poke'Catch save here. Tap this bookmark on pokecatch-online.app, in Safari.");
    return;
  }
  const box = document.createElement('div');
  box.id = 'catchalytics-copy';
  box.style.cssText =
    'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:2147483647;' +
    'padding:14px;background:#1c2030;color:#eef1f8;border:2px solid #333a52;border-radius:10px;' +
    'font:16px/1.3 system-ui,sans-serif;box-shadow:0 4px 0 rgba(0,0,0,.5)';
  const msg = document.createElement('p');
  msg.style.cssText = 'margin:0 0 12px';
  msg.textContent = `Catchalytics: save read (${Math.round(text.length / 1024)} KB). Copy it, then tap "From clipboard" in Catchalytics.`;
  const button = (label: string, bg: string) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = `padding:10px 16px;margin-right:8px;font:inherit;color:#fff;background:${bg};border:0;border-radius:6px`;
    return b;
  };
  const copy = button('Copy save', '#e3353b');
  const close = button('Close', '#2e3550');
  copy.onclick = () =>
    navigator.clipboard.writeText(text).then(
      () => {
        copy.textContent = 'Copied ✓';
        setTimeout(() => box.remove(), 1500);
      },
      (e: unknown) => alert(`Catchalytics: could not copy (${String(e)}).`),
    );
  close.onclick = () => box.remove();
  box.append(msg, copy, close);
  document.body.append(box);
}

/**
 * The script for an iOS Shortcut's "Run JavaScript on Web Page" action, for when Safari refuses bookmarklets. Read-only
 * like the bookmark: it returns the save's text (one localStorage key, never the login token) for "Copy to Clipboard".
 */
export const shortcutScript = `var save = localStorage.getItem('gachamon-save-v1');
completion(save || 'No Poke\\'Catch save on this page.');`;

/** The bookmark's address, to paste into a Safari bookmark. */
export const bookmarklet = `javascript:${encodeURIComponent(`(${copySave.toString()})()`)}`;
