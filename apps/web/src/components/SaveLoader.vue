<script setup lang="ts">
import { ref } from 'vue';
import { bookmarklet, shortcutScript } from '../composables/bookmarklet.ts';
import { extensionPresent } from '../composables/extension.ts';
import { useSave } from '../composables/save.ts';

const { save, loadedAt, loadFile, loadText, loadClipboard, copyForPhone, loadLocal, loadExtension, clear } = useSave();
const error = ref<string | null>(null);
const note = ref<string | null>(null);
const pasting = ref(false);
const pasted = ref('');
const isDev = import.meta.env.DEV;
const canReadClipboard = typeof navigator.clipboard?.readText === 'function';

async function run(fn: () => Promise<void> | void, done?: string) {
  error.value = null;
  note.value = null;
  try {
    await fn();
    pasting.value = false;
    pasted.value = '';
    note.value = done ?? null;
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function onFile(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = ''; // the same file can be picked again
  if (f) void run(() => loadFile(f));
}
const copyBookmark = () =>
  run(
    () => navigator.clipboard.writeText(bookmarklet),
    'Bookmark address copied. Paste it as the address of a Safari bookmark (steps below).',
  );
const copyScript = () =>
  run(() => navigator.clipboard.writeText(shortcutScript), 'Script copied. Paste it into the Run JavaScript on Web Page action.');
</script>

<template>
  <div class="loader">
    <div class="row">
      <button
        v-if="extensionPresent"
        class="btn primary"
        title="Read by the Catchalytics extension from the game's page"
        @click="run(loadExtension)"
      >
        From extension
      </button>
      <button
        v-if="canReadClipboard"
        class="btn"
        :class="{ primary: !extensionPresent }"
        title="A save code from Copy for phone, or the save itself"
        @click="run(loadClipboard)"
      >
        From clipboard
      </button>
      <label class="btn">
        Load save file
        <input type="file" accept=".json,.txt,application/json,text/plain" hidden @change="onFile" />
      </label>
      <button class="btn" @click="pasting = !pasting">Paste save</button>
      <button v-if="isDev" class="btn" title="private/save.json from `npm run save:export`" @click="run(loadLocal)">From toolkit</button>
      <button
        v-if="save"
        class="btn blue"
        title="Copies this save as a short code to paste into Catchalytics on your phone"
        @click="run(copyForPhone, 'Save code copied. Send it to your phone (Notes, chat, mail), copy it there, then tap From clipboard.')"
      >
        Copy for phone
      </button>
      <button v-if="save" class="btn" @click="clear()">Forget</button>
    </div>
    <p v-if="save" class="muted small when">
      Save from {{ save.updatedAt ? new Date(save.updatedAt).toLocaleString() : '?' }}
      <template v-if="loadedAt"> · loaded {{ new Date(loadedAt).toLocaleTimeString() }}</template>
    </p>
    <div v-if="pasting" class="paste">
      <textarea v-model="pasted" class="input" rows="4" placeholder="Paste the save code or the save JSON here" />
      <button class="btn primary" @click="run(() => loadText(pasted))">Load</button>
    </div>
    <p v-if="note" class="ok small">{{ note }}</p>
    <p v-if="error" class="err">{{ error }}</p>

    <details class="howto">
      <summary>On a phone?</summary>
      <p>
        <b>Install it.</b> In Safari, tap Share, then <i>Add to Home Screen</i>. Catchalytics then opens full screen and works offline. The
        Home Screen app keeps its own save, apart from Safari: load the save in the app itself.
      </p>
      <p><b>From your PC</b> (the extension reads the save there):</p>
      <ol>
        <li>On the PC, load the save and tap <i>Copy for phone</i>.</li>
        <li>Send the code to yourself: Notes, a chat with yourself, or mail.</li>
        <li>On the phone, copy the whole code and tap <i>From clipboard</i>.</li>
      </ol>
      <p>
        <b>From Safari on the phone.</b> This reads the save of Poke'Catch opened in Safari. The game's Home Screen app keeps its save to
        itself, and nothing else can read it: if you play there, tap the game's floppy button to save online, then open pokecatch-online.app
        in Safari, signed in to the same account. Both ways below only read the save and copy it, the same way the extension does.
      </p>
      <p><b>With a Shortcut</b> (set up once):</p>
      <ol>
        <li>In the Shortcuts app, tap <i>+</i> and name the shortcut <i>Copy save</i>.</li>
        <li>
          Add the action <i>Run JavaScript on Web Page</i>. Its web page is <i>Shortcut Input</i>. Delete its sample script, then
          <button class="btn small" @click="copyScript">Copy script</button> and paste it in its place.
        </li>
        <li>Add the action <i>Copy to Clipboard</i>, with the JavaScript result as its input.</li>
        <li>In the shortcut's details (ⓘ), turn on <i>Show in Share Sheet</i>, for Safari web pages.</li>
        <li>
          On pokecatch-online.app in Safari, tap Share, then <i>Copy save</i>. The first time, allow the shortcut to run on
          pokecatch-online.app.
        </li>
        <li>Come back here and tap <i>From clipboard</i>.</li>
      </ol>
      <p><b>With a bookmark.</b> Recent iOS versions may refuse it ("Safari can't run the script"): use the Shortcut then.</p>
      <ol>
        <li><button class="btn small" @click="copyBookmark">Copy bookmark</button></li>
        <li>Bookmark any page in Safari, then edit that bookmark: name it <i>Copy save</i> and paste the copied text as its address.</li>
        <li>On pokecatch-online.app in Safari, open your bookmarks and tap <i>Copy save</i>, then <i>Copy save</i> again in the box.</li>
        <li>Come back here and tap <i>From clipboard</i>.</li>
      </ol>
    </details>
  </div>
</template>

<style scoped>
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}
.when {
  margin: 8px 0 0;
}
.paste {
  display: flex;
  gap: 10px;
  margin-top: 10px;
  align-items: flex-start;
}
.paste textarea {
  flex: 1;
  min-width: 0;
  font-family: ui-monospace, monospace;
  font-size: 0.8rem;
}
.small {
  font-size: var(--fs-caption);
}
.ok {
  color: var(--green);
  margin: 8px 0 0;
}
.err {
  color: #ff8a93;
  margin: 8px 0 0;
}
.howto {
  margin-top: 10px;
  font-size: var(--fs-sm);
  color: var(--text-2);
}
.howto summary {
  cursor: pointer;
  color: var(--muted);
}
.howto p,
.howto ol {
  margin: 8px 0;
}
.howto ol {
  padding-left: 22px;
}
.howto li {
  margin: 4px 0;
}
.btn.small {
  height: 32px;
  font-size: var(--fs-caption);
}
@media (max-width: 640px) {
  .row .btn {
    flex: 1 1 calc(50% - 5px);
  }
  .paste {
    flex-direction: column;
    align-items: stretch;
  }
  .paste textarea {
    font-size: 16px;
  }
}
</style>
