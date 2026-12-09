// Popup: shows when the save was last copied from the game.

const status = document.getElementById('status');

chrome.storage.local.get('save').then((r) => {
  const save = (r as { save?: { text: string; at: number } }).save;
  if (!status) return;
  status.textContent = save
    ? `Save copied ${new Date(save.at).toLocaleString()} (${Math.round(save.text.length / 1024)} KB).`
    : "No save yet: open Poke'Catch in this browser.";
});
