// Popup: today's activities from the copied save, plus what the game's home screen showed (Candy Factory type, raid boss).
// Each line opens the matching dashboard page.
import { dailyChecklist, gameDay, parseSave, REGIONS, regionOf } from '@pokecatch/core';

const DASHBOARD = 'https://nerfedatt.github.io/catchalytics';

/** Type colours (the game's TYPES[].color), darkened a little for white text. */
const TYPE_COLORS: Record<string, string> = {
  normal: '#8a8963',
  fire: '#d96b1c',
  water: '#4a76d6',
  grass: '#5ea434',
  electric: '#d4a106',
  ice: '#1f9fc4',
  fighting: '#c22e28',
  poison: '#a33ea1',
  ground: '#b8963f',
  flying: '#8a6fdc',
  psychic: '#e03d72',
  bug: '#8a9a12',
  rock: '#9a8728',
  ghost: '#735797',
  dragon: '#6f35fc',
  dark: '#705746',
  steel: '#8a8aa8',
  fairy: '#c0688f',
};

interface Live {
  candy?: { day: string; type: string };
  bloc?: { day: string; name: string; item: string | null };
  raid?: { day: string; id: number; canReroll: boolean };
}

const $ = (id: string) => document.getElementById(id)!;
const open = (path: string) => void chrome.tabs.create({ url: DASHBOARD + path });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

$('open').addEventListener('click', (e) => {
  e.preventDefault();
  open('/');
});

const { save, live = {} } = (await chrome.storage.local.get(['save', 'live'])) as { save?: { text: string; at: number }; live?: Live };
const status = $('status');
const list = $('today');
const day = gameDay();

if (!save) {
  status.textContent = "No save yet: open Poke'Catch in this browser.";
} else {
  status.textContent = `Save copied ${new Date(save.at).toLocaleString()}`;
  let items: ReturnType<typeof dailyChecklist> = [];
  try {
    items = dailyChecklist(parseSave(save.text), day);
  } catch {
    status.textContent = 'The copied save could not be read.';
  }
  for (const it of items) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.className = it.done ? 'done' : '';
    b.title = `Open ${it.label} in the dashboard`;
    b.innerHTML = `<span class="tick">${it.done ? '✓' : ''}</span><span>${it.icon}</span><span class="lbl"></span>`;
    b.querySelector('.lbl')!.textContent = it.label + (it.progress ? ` · ${it.progress}` : '');
    if (it.key === 'candy' && live.candy?.day === day) {
      const t = document.createElement('span');
      t.className = 'type';
      t.style.background = TYPE_COLORS[live.candy.type] ?? '#666';
      t.textContent = cap(live.candy.type);
      b.append(t);
    }
    if (it.key === 'bloc' && live.bloc?.day === day) {
      const t = document.createElement('span');
      t.className = 'muted';
      t.textContent = live.bloc.name;
      if (live.bloc.item) {
        const img = document.createElement('img');
        img.src = `https://pokecatch-online.app/assets/items/${live.bloc.item}.png`;
        img.alt = '';
        img.className = 'item';
        b.append(t, img);
      } else b.append(t);
    }
    if (it.key === 'raid' && live.raid?.day === day) {
      const img = document.createElement('img');
      img.src = `https://pokecatch-online.app/assets/pokemon/shiny/${live.raid.id}.png`;
      img.alt = '';
      const region = REGIONS.find((r) => r.key === regionOf(live.raid!.id))?.name ?? '';
      img.title = `Today's boss (${region})${live.raid.canReroll ? ' · redraw still possible' : ''}`;
      b.append(img);
    }
    b.addEventListener('click', () => open(it.path));
    li.append(b);
    list.append(li);
  }
}
