import './style.css';
import { ROOMS, WORLDS, byId, otherWorlds, emblem, type RoomDef } from './worlds';
import { Stage, type Hotspot } from './stage';

// On n9omi.github.io links stay root-relative; anywhere else (a preview host) they point at the live site.
const SITE = location.hostname === 'n9omi.github.io' ? '' : 'https://n9omi.github.io';
type Act = { id: string; href: string; panel?: string };
const ACTIONS: Act[] = [
  { id: 'CV', href: SITE + '/cv/' }, { id: 'Publications', href: SITE + '/publications/' }, { id: 'GitHub', href: 'https://github.com/n9omi' },
  { id: 'Maps', href: SITE + '/maps/' }, { id: 'Commodities', href: SITE + '/commodities/' }, { id: 'Econometrics', href: SITE + '/econometrics/' },
  { id: 'ML', href: SITE + '/ml/' }, { id: 'Labor', href: SITE + '/labor/' }, { id: 'Law', href: SITE + '/law/' },
  { id: 'Workers Hotline Bling', href: SITE + '/workersHLB/' },
  { id: '35mm', href: 'https://www.flickr.com/photos/kuruntang/albums/72177720323354601', panel: 'film' },
  { id: 'Radio', href: 'https://open.spotify.com/playlist/0TKUS1V4Awm7Hsk1J2kLBo', panel: 'radio' },
  { id: 'Contact', href: '#contact', panel: 'contact' }, { id: ':)', href: SITE + '/img/smile.jpg', panel: 'smile' },
];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const app = $('app');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

for (const id of ['who', 'index-link', 'fail-index']) ($(id) as HTMLAnchorElement).href = SITE + '/';

// ---------------------------------------------------------------- rail
const actionsEl = $('actions');
actionsEl.innerHTML = ACTIONS.map((a) => {
  const dot = a.id === 'Workers Hotline Bling' ? '<span class="whb-dot" aria-hidden="true"></span>' : '';
  return a.panel
    ? `<li><a href="${a.href}" role="button" data-panel="${a.panel}" data-act="${esc(a.id)}" aria-expanded="false">${esc(a.id)}</a></li>`
    : `<li><a href="${a.href}" data-act="${esc(a.id)}">${dot}${esc(a.id)}</a></li>`;
}).join('');
actionsEl.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest('a[data-panel]') as HTMLElement | null;
  if (!a) return;
  e.preventDefault();
  togglePanel(a.dataset.panel!, a);
});
$('menu-btn').addEventListener('click', () => {
  const open = !$('rail').classList.contains('open');
  $('rail').classList.toggle('open', open);
  $('menu-btn').setAttribute('aria-expanded', String(open));
});

// ---------------------------------------------------------------- panels (one at a time)
let panelOpener: HTMLElement | null = null; let panelKind = '';
let photos: any[] | null = null; let tracks: any[] | null = null; let lastTrack = -1;
const smile = $<HTMLImageElement>('smile');
async function getJSON(path: string) {
  const r = await fetch(SITE + path); if (!r.ok) throw new Error(String(r.status)); return r.json();
}
function closePanel() {
  $('panel').hidden = true; $('panel-body').innerHTML = '';
  document.querySelectorAll('[data-panel][aria-expanded="true"]').forEach((el) => el.setAttribute('aria-expanded', 'false'));
  if (panelOpener) panelOpener.focus();
  panelOpener = null; panelKind = '';
}
function openPanel(kind: string, title: string, html: string, opener?: HTMLElement | null) {
  smileOff();
  document.querySelectorAll('[data-panel][aria-expanded="true"]').forEach((el) => el.setAttribute('aria-expanded', 'false'));
  panelKind = kind; panelOpener = opener || null;
  $('panel-title').textContent = title; $('panel-body').innerHTML = html; $('panel').hidden = false;
  document.querySelectorAll(`[data-panel="${kind}"]`).forEach((el) => el.setAttribute('aria-expanded', 'true'));
  ($('panel-close') as HTMLButtonElement).focus();
}
$('panel-close').addEventListener('click', closePanel);
function renderPhotos() {
  const pick = photos!.slice().sort(() => Math.random() - 0.5).slice(0, 8);
  $('film-grid').innerHTML = pick.map((p) => `<a href="${esc(p.page)}" target="_blank" rel="noopener"><img src="${esc(p.n[0])}" width="${p.n[1]}" height="${p.n[2]}" loading="lazy" alt="${esc(p.alt || '35mm photograph')}"></a>`).join('');
}
function playTrack() {
  if (!tracks || !tracks.length) return;
  let i = Math.floor(Math.random() * tracks.length); if (tracks.length > 1 && i === lastTrack) i = (i + 1) % tracks.length; lastTrack = i;
  const t = tracks[i];
  $('radio-slot').innerHTML = `<iframe title="${esc(t.title)} by ${esc(t.artist)} on Spotify" allow="encrypted-media; clipboard-write" loading="lazy" src="https://open.spotify.com/embed/track/${esc(t.id)}?utm_source=generator"></iframe>`;
}
function smileOff() { smile.hidden = true; document.querySelectorAll('[data-panel="smile"]').forEach((el) => el.setAttribute('aria-expanded', 'false')); }
function togglePanel(kind: string, opener?: HTMLElement | null) {
  if (panelKind === kind && !$('panel').hidden) return closePanel();
  if (kind === 'film') {
    openPanel('film', '35mm', `<p class="row"><a class="tb" href="#" id="film-shuffle" role="button">Shuffle</a><a class="tb" href="${ACTIONS[10].href}">The album on Flickr</a></p><p id="film-status">Loading…</p><div class="grid" id="film-grid"></div>`, opener);
    $('film-shuffle').addEventListener('click', (e) => { e.preventDefault(); if (photos?.length) renderPhotos(); });
    const go = () => { $('film-status').hidden = true; renderPhotos(); };
    if (photos) go(); else getJSON('/film/shuffle.json').then((d) => { photos = d.photos || []; go(); }).catch(() => { $('film-status').textContent = 'Couldn’t load the photos here. The album link still works.'; });
  } else if (kind === 'radio') {
    openPanel('radio', 'Radio', `<p class="row"><a class="tb" href="#" id="radio-next" role="button">Another song</a><a class="tb" href="${ACTIONS[11].href}">The playlist on Spotify</a></p><div id="radio-slot"><p>Loading…</p></div>`, opener);
    $('radio-next').addEventListener('click', (e) => { e.preventDefault(); playTrack(); });
    if (tracks) playTrack(); else getJSON('/radio/tracks.json').then((d) => { tracks = d.tracks || []; playTrack(); }).catch(() => { $('radio-slot').innerHTML = '<p>Couldn’t load the playlist here. The Spotify link still works.</p>'; });
  } else if (kind === 'contact') {
    openPanel('contact', 'Contact', '<p>ngtinga at gmail dot com</p><p><a href="https://www.linkedin.com/in/naomitinga/">LinkedIn</a></p>', opener);
  } else if (kind === 'smile') {
    closePanel();
    smile.src = SITE + '/img/smile.jpg'; smile.hidden = false;
    document.querySelectorAll('[data-panel="smile"]').forEach((el) => el.setAttribute('aria-expanded', 'true'));
    bounce();
  }
}
let bx = 40, by = 80, bvx = 60, bvy = 45, braf = 0, blast = 0;
function bounce() {
  cancelAnimationFrame(braf); blast = 0;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { smile.style.transform = `translate(${bx}px, ${by}px)`; return; }
  const step = (t: number) => {
    if (smile.hidden) return;
    const dt = Math.min(50, t - (blast || t)) / 1000; blast = t;
    const w = innerWidth - smile.offsetWidth, h = innerHeight - smile.offsetHeight;
    bx += bvx * dt; by += bvy * dt;
    if (bx < 0 || bx > w) { bvx = -bvx; bx = Math.max(0, Math.min(bx, w)); }
    if (by < 0 || by > h) { bvy = -bvy; by = Math.max(0, Math.min(by, h)); }
    smile.style.transform = `translate(${bx}px, ${by}px)`;
    braf = requestAnimationFrame(step);
  };
  braf = requestAnimationFrame(step);
}
smile.addEventListener('click', smileOff);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('panel').hidden) closePanel();
  else if (!smile.hidden) smileOff();
  else if (!$('worlds-menu').hidden) closeWorlds(true);
});

// ---------------------------------------------------------------- worlds menu
const wm = $('worlds-menu'), wb = $('worlds-btn');
function closeWorlds(focus = false) { wm.hidden = true; wb.setAttribute('aria-expanded', 'false'); if (focus) wb.focus(); }
wb.addEventListener('click', () => {
  const open = wm.hidden; wm.hidden = !open; wb.setAttribute('aria-expanded', String(open));
  if (open) (wm.querySelector('a') as HTMLElement)?.focus();
});
document.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('.worlds')) closeWorlds(); });
function renderWorldsMenu(cur: RoomDef) {
  const items = [byId('blue-pill')!, byId('red-pill')!, ...WORLDS.slice(1)].filter(Boolean);
  wm.innerHTML = items.map((r) => `<li><a href="#${r.id}" data-room="${r.id}"${r.id === cur.id ? ' aria-current="page"' : ''}>${emblem(r.emblem)}${esc(r.id === 'red-pill' ? 'Matrix · Red' : r.id === 'blue-pill' ? 'Matrix · Blue' : r.world)}<small>${r.kind === 'gaussian' ? '3D' : '360°'}</small></a></li>`).join('');
}

// ---------------------------------------------------------------- doorways (host-styled)
function doorway(cur: RoomDef): HTMLElement {
  const nav = document.createElement('nav');
  nav.className = 'door door--' + cur.doorway;
  nav.setAttribute('aria-label', 'Doorways to the other worlds');
  const list = otherWorlds(cur.id);
  const times = ['22:40', '23:05', '23:30', '23:55', '00:20', '00:45', '01:10'];
  const link = (r: RoomDef, i: number) => {
    const name = esc(r.world);
    switch (cur.doorway) {
      case 'vhs': return `<a href="#${r.id}" data-room="${r.id}" aria-label="${name}">${emblem(r.emblem, '#ECE8DC', 16)}<span>${name}</span></a>`;
      case 'ls': return `<a href="#${r.id}" data-room="${r.id}">${r.id}/</a>`;
      case 'slate': return `<a href="#${r.id}" data-room="${r.id}"><span class="t">${times[i]}</span>${emblem(r.emblem, '#EDEAE2')}<span>${name}</span></a>`;
      case 'keys': return `<a href="#${r.id}" data-room="${r.id}" aria-label="${name}">${emblem(r.emblem, '#4A0712', 16)}<span>${name}</span></a>`;
      case 'cards': return `<a href="#${r.id}" data-room="${r.id}">${emblem(r.emblem, '#201E1A')}Case 0${i + 1} · ${name}</a>`;
      case 'dial': return `<a href="#${r.id}" data-room="${r.id}"><b>${i + 1}</b>${emblem(r.emblem, '#111', 14)}${name}</a>`;
      case 'containers': {
        const col = ['#24453A', '#3B3934', '#6B1E24', '#4A4F55', '#8A3B22', '#9C3A22', '#5C1512'][i];
        return `<a href="#${r.id}" data-room="${r.id}" style="background-color:${col}">${emblem(r.emblem, '#F6E7C8', 16)}${name}</a>`;
      }
      default: return `<a href="#${r.id}" data-room="${r.id}">${emblem(r.emblem, cur.doorway === 'keys-orbit' ? '#FFE2D8' : 'currentColor', 14)}<span>${name}</span></a>`;
    }
  };
  let head = `<div class="door-title">${esc(cur.doorwayTitle)}</div>`;
  if (cur.doorway === 'dial') head = `<div class="door-title"><span>${esc(cur.doorwayTitle)}</span><span style="color:#C21A12">●</span></div>`;
  if (cur.doorway === 'ls') {
    nav.innerHTML = `<div class="door-title">naomi@cinema:~$ ls ~/cinema</div>${list.map(link).join('')}
      <p class="term-line">ls · cd &lt;world&gt; · blue · help · index</p>
      <form id="term"><label for="cmd" style="color:#79FF99">$</label><input id="cmd" autocomplete="off" spellcheck="false" aria-describedby="cmd-out"><button class="tb" style="min-height:34px">Run</button></form>
      <p class="term-line" id="cmd-out" aria-live="polite"></p>`;
    nav.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = nav.querySelector('input')!; const v = input.value.trim().toLowerCase().replace(/^cd\s+/, '').replace(/\/$/, '');
      const out = nav.querySelector('#cmd-out')!;
      const target = v === 'blue' ? 'blue-pill' : ROOMS.find((r) => (r.id === v || r.world.toLowerCase() === v) && byId(r.id))?.id;
      if (target && target !== 'red-pill') go(target);
      else if (v === 'index') location.href = SITE + '/';
      else if (v === 'ls' || v === 'help' || v === '') out.textContent = 'cd <world> opens a room. blue returns to the bedroom. index opens the plain site.';
      else { const act = ACTIONS.find((a) => a.id.toLowerCase() === v); if (act) runAction(act.id); else out.textContent = 'Try help to see available links.'; }
      input.value = ''; input.focus();
    });
  } else nav.innerHTML = head + list.map(link).join('');
  return nav;
}

// ---------------------------------------------------------------- actions from hotspots
function runAction(id: string, opener?: HTMLElement | null) {
  if (id.startsWith('room:')) return go(id.slice(5));
  const a = ACTIONS.find((x) => x.id === id); if (!a) return;
  if (a.panel) togglePanel(a.panel, opener); else location.href = a.href;
}
function hotspotEl(h: Hotspot): HTMLElement {
  const isLink = !h.action.startsWith('room:') && !h.note && !ACTIONS.find((a) => a.id === h.action)?.panel;
  const el = document.createElement(isLink ? 'a' : 'button');
  el.className = 'hot';
  el.textContent = h.label;
  if (isLink) (el as HTMLAnchorElement).href = ACTIONS.find((a) => a.id === h.action)!.href;
  else el.addEventListener('click', () => {
    if (h.note) {
      const act = ACTIONS.find((a) => a.id === h.action);
      openPanel('note', h.note.title, `<p>${esc(h.note.body)}</p><p><a class="tb" href="${act ? act.href : '#'}">${esc(h.note.link)}</a></p>`, el);
    }
    else runAction(h.action, el);
  });
  return el;
}

// ---------------------------------------------------------------- routing
const stage = new Stage($('stage'), {
  hotspotEl, doorway,
  status: (t) => { $('status').textContent = t; },
});
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest('a[data-room]') as HTMLAnchorElement | null;
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault(); closeWorlds(); go(a.dataset.room!);
});
let current: RoomDef | null = null;
function go(id: string, push = true) {
  const def = byId(id) || byId('blue-pill')!;
  if (current?.id === def.id) return;
  current = def;
  if (push && location.hash.slice(1) !== def.id) location.hash = def.id;
  else if (!push && location.hash && location.hash.slice(1) !== def.id) history.replaceState(null, '', '#' + def.id); // unknown or unreleased room
  const t = def.theme;
  Object.entries({ bg: t.bg, panel: t.panel, ink: t.ink, dim: t.dim, accent: t.accent, line: t.line, rail: t.rail, display: t.display })
    .forEach(([k, v]) => app.style.setProperty('--' + k, v));
  app.classList.toggle('upper', !!t.upper);
  document.documentElement.style.background = t.bg;
  $('room-title').textContent = `${def.id === 'red-pill' ? 'Matrix · Red' : def.id === 'blue-pill' ? 'Matrix · Blue' : def.world} · ${def.film} · ${def.kind === 'gaussian' ? 'walk-in 3D' : '360° set'}`;
  document.title = `Naomi Luna-Tinga · ${def.world}`;
  $('pills').hidden = def.world !== 'Matrix';
  document.querySelectorAll('.pill').forEach((p) => p.setAttribute('aria-current', String((p as HTMLElement).dataset.room === def.id)));
  actionsEl.querySelectorAll('[data-act]').forEach((a) => {
    if ((a as HTMLElement).dataset.act === def.current) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  renderWorldsMenu(def);
  closePanel();
  stage.load(def);
}
// rooms are addressed by hash (#war-room) so links work on GitHub Pages and inside preview frames alike
const fromUrl = () => location.hash.slice(1) || new URLSearchParams(location.search).get('room') || 'blue-pill';
addEventListener('hashchange', () => go(fromUrl(), false));
go(fromUrl(), false);
