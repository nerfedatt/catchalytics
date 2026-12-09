<script setup lang="ts">
import { ref } from 'vue';
import { extensionPresent } from '../composables/extension.ts';
import { useSave } from '../composables/save.ts';

const { save, loadedAt, loadFile, loadText, loadLocal, loadExtension, clear } = useSave();
const error = ref<string | null>(null);
const pasting = ref(false);
const pasted = ref('');
const isDev = import.meta.env.DEV;

async function run(fn: () => Promise<void> | void) {
  error.value = null;
  try {
    await fn();
    pasting.value = false;
    pasted.value = '';
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function onFile(ev: Event) {
  const f = (ev.target as HTMLInputElement).files?.[0];
  if (f) run(() => loadFile(f));
}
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
      <label class="btn" :class="{ primary: !extensionPresent }">
        Load save file
        <input type="file" accept=".json,application/json" hidden @change="onFile" />
      </label>
      <button class="btn" @click="pasting = !pasting">Paste save</button>
      <button v-if="isDev" class="btn" title="private/save.json from `npm run save:export`" @click="run(loadLocal)">From toolkit</button>
      <button v-if="save" class="btn" @click="clear()">Forget</button>
      <span v-if="save" class="muted small">
        Save from {{ save.updatedAt ? new Date(save.updatedAt).toLocaleString() : '?' }}
        <template v-if="loadedAt"> · loaded {{ new Date(loadedAt).toLocaleTimeString() }}</template>
      </span>
    </div>
    <div v-if="pasting" class="paste">
      <textarea v-model="pasted" class="input" rows="4" placeholder="Paste the save JSON here" />
      <button class="btn primary" @click="run(() => loadText(pasted))">Load</button>
    </div>
    <p v-if="error" class="err">{{ error }}</p>
  </div>
</template>

<style scoped>
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}
.paste {
  display: flex;
  gap: 10px;
  margin-top: 10px;
  align-items: flex-start;
}
.paste textarea {
  flex: 1;
  font-family: ui-monospace, monospace;
  font-size: 0.8rem;
}
.small {
  font-size: 0.85rem;
}
.err {
  color: #ff8a93;
  margin: 8px 0 0;
}
</style>
