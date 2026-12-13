<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import MonPic from './MonPic.vue';
import { alertsOn, clearNotices, markAllRead, notices, toggleAlerts, unread, type Notice } from '../composables/alerts.ts';

const open = ref(false);
const root = ref<HTMLElement | null>(null);
const router = useRouter();

// What you saw counts as read once the list closes.
watch(open, (v, was) => {
  if (was && !v) markAllRead();
});
const onDoc = (e: MouseEvent) => {
  // The path is taken at dispatch: a button the click removed (Clear) still counts as inside.
  if (open.value && root.value && !e.composedPath().includes(root.value)) open.value = false;
};
document.addEventListener('click', onDoc);
onBeforeUnmount(() => document.removeEventListener('click', onDoc));

const go = (n: Notice) => {
  open.value = false;
  if (n.link) void router.push(n.link);
};
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 1) return 'now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
};
</script>

<template>
  <div ref="root" class="bell">
    <button class="btn ring" :title="unread ? `${unread} new alert${unread > 1 ? 's' : ''}` : 'Alerts'" @click="open = !open">
      🔔<span v-if="unread" class="count">{{ unread > 99 ? '99+' : unread }}</span>
    </button>
    <div v-if="open" class="drop panel">
      <div class="drop-head">
        <b>Alerts</b>
        <span class="grow" />
        <button
          class="btn small"
          :title="alertsOn ? 'Desktop notifications are on' : 'Also pop up a desktop notification'"
          @click="toggleAlerts"
        >
          {{ alertsOn ? '🔔 Desktop on' : '🔕 Desktop off' }}
        </button>
        <button v-if="notices.length" class="btn small" @click="clearNotices">Clear</button>
      </div>
      <p v-if="!notices.length" class="muted empty">
        No alerts yet. Mega raids and weather/time-bound Mega Stone sources for stones you're missing show up here while a tab of this
        dashboard is open.
      </p>
      <ul v-else>
        <li v-for="n in notices" :key="n.id" :class="{ new: !n.read, link: !!n.link }" @click="go(n)">
          <MonPic v-if="n.mon != null" :id="n.mon" :shiny="n.shiny" :item="n.stone" :size="48" />
          <span v-else-if="n.icon" class="pic"><img :src="n.icon" alt="" /><img v-if="n.badge" class="badge" :src="n.badge" alt="" /></span>
          <div class="txt">
            <b>{{ n.title }}</b>
            <span class="muted body">{{ n.body }}</span>
          </div>
          <small class="muted when">{{ ago(n.at) }}</small>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.bell {
  position: relative;
  margin-left: auto;
  font-family: var(--font);
  font-size: var(--fs-body);
  text-shadow: none;
}
.ring {
  position: relative;
  padding: 4px 10px;
  line-height: 1.15;
}
.count {
  position: absolute;
  top: -7px;
  right: -7px;
  min-width: 18px;
  padding: 1px 4px;
  border-radius: 9px;
  background: var(--yellow);
  color: #000;
  font-size: var(--fs-caption);
  text-align: center;
}
.drop {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 60;
  width: 380px;
  max-height: 460px;
  display: flex;
  flex-direction: column;
}
.drop-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 2px solid var(--line);
}
.grow {
  flex: 1;
}
.btn.small {
  padding: 2px 8px;
  font-size: var(--fs-sm);
}
.empty {
  margin: 0;
  padding: 12px;
  font-size: var(--fs-sm);
}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
  overflow-y: auto;
}
li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
}
li.link {
  cursor: pointer;
}
li.link:hover {
  background: var(--panel-2);
}
li.new {
  box-shadow: inset 3px 0 0 var(--yellow);
}
.pic {
  position: relative;
  flex: none;
  width: 40px;
  height: 40px;
}
.pic img {
  width: 40px;
  height: 40px;
  image-rendering: pixelated;
}
.pic .badge {
  position: absolute;
  right: -4px;
  bottom: -4px;
  width: 20px;
  height: 20px;
}
.txt {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  font-size: var(--fs-sm);
}
.body {
  white-space: pre-line;
}
.when {
  flex: none;
  font-size: var(--fs-caption);
}
@media (max-width: 640px) {
  .drop {
    position: fixed;
    top: calc(64px + env(safe-area-inset-top, 0px));
    left: calc(8px + env(safe-area-inset-left, 0px));
    right: calc(8px + env(safe-area-inset-right, 0px));
    width: auto;
    max-height: min(460px, 70dvh);
  }
}
</style>
