import type {
  PotokError,
  PotokProfile,
  PotokSdk,
} from './potok';
import { DASH, FINDS, HALL, LOOK, MESSAGE, NET, RETURN, RULES } from './game/config';
import { ArenaAudio, AUDIO_MUTED_KEY } from './game/audio';
import { ACCESSORIES, accessoryName } from './game/accessories';
import { PotokGame, type FindHint, type HudState } from './game/game';
import {
  accessoryCopies,
  defaultWardrobe,
  findAccessory,
  loadWardrobe,
  makeLookRecord,
  mergeWardrobe,
  normalizeLook,
  ownedAccessories,
  paletteColorName,
  paletteCss,
  readLocalWardrobe,
  saveWardrobe,
  spendAccessory,
  totalAccessories,
  writeLocalWardrobe,
  type FishLook,
  type Wardrobe,
} from './game/looks';
import {
  flushPending,
  loadHall,
  makeHallRecord,
  queuePending,
  removePending,
  safeLocalStorage,
  saveScore,
  type HallRecord,
  type StorageLike,
} from './game/hof';
import type { LiveMsg } from './game/protocol';
import { EMOTE_GLYPHS, EMOTE_LABELS } from './game/emotes';
import { isTypingTarget } from './game/input';
import { hashString } from './game/rng';

if (import.meta.env.DEV) {
  const { installDevPotok } = await import('./potok-dev');
  installDevPotok();
}

// No top-level await below this point: the build wrapper (vite.config.ts) runs
// this code inside a plain function.

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing #${id}`);
  }
  return element as T;
}

const app = byId<HTMLDivElement>('app');
const sceneHost = byId<HTMLDivElement>('scene-host');
const startScreen = byId<HTMLElement>('start-screen');
const hud = byId<HTMLDivElement>('hud');
const groupNameElement = byId<HTMLSpanElement>('group-name');
const startStatus = byId<HTMLParagraphElement>('start-status');
const joinButton = byId<HTMLButtonElement>('btn-join');
const hofStart = byId<HTMLDivElement>('hof-start');
const hudRoom = byId<HTMLSpanElement>('hud-room');
const hudPlayers = byId<HTMLSpanElement>('hud-players');
const hudPlayersTwo = byId<HTMLSpanElement>('hud-players-2');
const hudScore = byId<HTMLElement>('hud-score');
const hudTime = byId<HTMLSpanElement>('hud-time');
const hudRank = byId<HTMLSpanElement>('hud-rank');
const hudCombo = byId<HTMLDivElement>('hud-combo');
const hudComboX = byId<HTMLSpanElement>('hud-combo-x');
const hudComboChain = byId<HTMLSpanElement>('hud-combo-chain');
const hudFind = byId<HTMLDivElement>('hud-find');
const hudFindArrow = byId<HTMLSpanElement>('hud-find-arrow');
const hudFindName = byId<HTMLSpanElement>('hud-find-name');
const hudFindDistance = byId<HTMLSpanElement>('hud-find-distance');
const lookBlock = byId<HTMLDivElement>('look-block');
const lookColors = byId<HTMLDivElement>('look-colors');
const lookAccessories = byId<HTMLDivElement>('look-accessories');
const lookCount = byId<HTMLSpanElement>('look-count');
const lookButton = byId<HTMLButtonElement>('btn-look');
const lookBar = byId<HTMLDivElement>('look-bar');
const leaderList = byId<HTMLOListElement>('leader-list');
const leaderboard = byId<HTMLElement>('leaderboard');
const boardButton = byId<HTMLButtonElement>('btn-board');
const soundButton = byId<HTMLButtonElement>('btn-sound');
const emoteButton = byId<HTMLButtonElement>('btn-emote');
const emoteBar = byId<HTMLDivElement>('emote-bar');
const chatButton = byId<HTMLButtonElement>('btn-chat');
const chatForm = byId<HTMLFormElement>('chat-form');
const chatInput = byId<HTMLInputElement>('chat-input');
const chatCount = byId<HTMLSpanElement>('chat-count');
const fullscreenButton = byId<HTMLButtonElement>('btn-fullscreen');
const leaveButton = byId<HTMLButtonElement>('btn-leave');
const toastElement = byId<HTMLDivElement>('toast');
const joystick = byId<HTMLDivElement>('joystick');
const joystickKnob = byId<HTMLDivElement>('joystick-knob');
const actionButton = byId<HTMLButtonElement>('btn-action');
const dropButton = byId<HTMLButtonElement>('btn-drop');
const dropCount = byId<HTMLSpanElement>('drop-count');

let sdk: PotokSdk | null = null;
let storage: StorageLike | null = null;
const audio = new ArenaAudio();
let wardrobe: Wardrobe | null = null;
let wardrobeSaveTimer = 0;
let lastSavedLook = '';
let profile: PotokProfile | null = null;
let groupName = 'Potok';
let game: PotokGame | null = null;
let liveJoined = false;
let joining = false;
let leaving = false;
let guestMode = false;
let unsubPresence: (() => void) | null = null;
let unsubBroadcast: (() => void) | null = null;
let reconnectTimer = 0;
let reconnecting = false;
let lastNetToast = 0;
let toastTimer = 0;
let hallRefreshTimer = 0;
let lastPendingAt = 0;
let lastLeaderSignature = '';
// Hall of fame writes: values are only ever added, so the best score of a run
// reaches the server once, however often hide, pagehide and the leave button try.
let savedRunId = '';
let savedScore = 0;
let tokenBucket: number = NET.bucketSize;
let tokenAt = performance.now();

function formatTime(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function rankText(rank: number): string {
  return rank > 0 ? `${rank}. mesto` : '—';
}

/** Ground distance in arena units, which the HUD shows as metres. */
function formatDistance(units: number): string {
  return `${Math.max(1, Math.round(units))} m`;
}

function setStartStatus(message: string): void {
  startStatus.textContent = message;
}

function setJoinButton(label: string, disabled: boolean): void {
  joinButton.textContent = label;
  joinButton.disabled = disabled;
}

function showToast(message: string): void {
  toastElement.textContent = message;
  toastElement.classList.add('is-visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastElement.classList.remove('is-visible');
  }, 3_600);
}

function setEmoteBar(open: boolean): void {
  if (open) {
    // One palette at a time: the bars sit in the same place.
    setChatBar(false);
    setLookBar(false);
  }

  emoteBar.classList.toggle('is-open', open);
  emoteButton.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function setChatBar(open: boolean): void {
  if (open) {
    setEmoteBar(false);
    setLookBar(false);
  }

  chatForm.classList.toggle('is-open', open);
  chatButton.setAttribute('aria-expanded', open ? 'true' : 'false');

  if (open) {
    // Typing must not swim: keys held by the arena are let go before the field
    // takes the keyboard.
    game?.clearInput();
    chatInput.focus();
    chatInput.select();
    return;
  }

  if (document.activeElement === chatInput) {
    chatInput.blur();
  }
}

// The wardrobe of the arena: the same chips as the start screen, so an
// accessory can be changed without leaving the stream.
function setLookBar(open: boolean): void {
  if (open) {
    setEmoteBar(false);
    setChatBar(false);
    const current = currentWardrobe();
    renderAccessoryChips(lookBar, current, accessoryCopies(current));
  }

  lookBar.classList.toggle('is-open', open);
  lookButton.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function syncChatCount(): void {
  chatCount.textContent = `${chatInput.value.length}/${MESSAGE.maxLength}`;
}

function sendChatMessage(): void {
  if (!game || !chatInput.value.trim()) {
    return;
  }

  // A message inside the cooldown keeps the typed text, so nothing is lost.
  if (!game.sendMessage(chatInput.value)) {
    showToast('Sačekaj trenutak pre sledeće poruke.');
    return;
  }

  chatInput.value = '';
  syncChatCount();
  setChatBar(false);
}

function syncSoundButton(): void {
  const muted = audio.isMuted;
  soundButton.classList.toggle('is-muted', muted);
  soundButton.setAttribute('aria-pressed', muted ? 'true' : 'false');
  soundButton.setAttribute('aria-label', muted ? 'Uključi zvuk' : 'Isključi zvuk');
}

function readAudioMuted(): boolean {
  try {
    return storage?.getItem(AUDIO_MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

function setAudioMuted(muted: boolean): void {
  audio.setMuted(muted);
  try {
    if (muted) {
      storage?.setItem(AUDIO_MUTED_KEY, '1');
    } else {
      storage?.removeItem(AUDIO_MUTED_KEY);
    }
  } catch {
    // A sandbox without storage only forgets the choice.
  }
  syncSoundButton();
}

function currentWardrobe(): Wardrobe {
  return wardrobe ?? defaultWardrobe(profile?.id ?? 0);
}

/** Copies found and given back both belong to the signature: both are state. */
function lookSignature(value: Wardrobe): string {
  return `${value.look.color}:${value.look.accessory}:${value.found.join(',')}:${value.spent.join(',')}`;
}

function applyWardrobe(next: Wardrobe, persist: boolean): void {
  wardrobe = next;
  game?.setLook(next.look);
  renderLook();

  if (!persist) {
    lastSavedLook = lookSignature(next);
    return;
  }

  if (profile) {
    writeLocalWardrobe(storage, makeLookRecord(profile.id, next));
  }
  scheduleWardrobeSave();
}

function chooseLook(look: FishLook): void {
  const base = currentWardrobe();
  applyWardrobe({ ...base, look: normalizeLook(look), at: new Date().toISOString() }, true);
}

/**
 * Gives one copy of the worn accessory back to the stream: the wardrobe spends
 * a copy, the arena pays `RULES.returnScore`, and the copy becomes a find the
 * whole room sees. While another copy remains, the fish keeps wearing it.
 */
function dropAccessory(): void {
  if (!game || !profile) {
    return;
  }

  const current = currentWardrobe();
  const spent = spendAccessory(current);
  if (!spent) {
    showToast('Nemaš aksesoar da vratiš u potok.');
    return;
  }

  const name = accessoryName(current.look.accessory);
  if (!game.returnAccessory(spent.look)) {
    showToast('Sačekaj trenutak pre nego što vratiš aksesoar.');
    return;
  }

  applyWardrobe({ ...spent, at: new Date().toISOString() }, true);
  showToast(`${name} vraćen u potok · +${RULES.returnScore}`);
}

// The picker and the wardrobe are built from the same lists the fish uses, so a
// colour or an accessory cannot drift between the HUD and the water.
function renderLook(): void {
  if (!profile) {
    lookBlock.classList.add('is-hidden');
    syncDropButton();
    return;
  }

  lookBlock.classList.remove('is-hidden');
  const current = currentWardrobe();
  const counts = accessoryCopies(current);
  const owned = ownedAccessories(current);

  lookColors.replaceChildren();
  LOOK.palette.forEach((_, index) => {
    const label = paletteColorName(index);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = index === current.look.color ? 'look-swatch is-active' : 'look-swatch';
    button.style.background = paletteCss(index);
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', index === current.look.color ? 'true' : 'false');
    button.addEventListener('click', () =>
      chooseLook({ color: index, accessory: current.look.accessory }),
    );
    lookColors.appendChild(button);
  });

  renderAccessoryChips(lookAccessories, current, counts);
  renderAccessoryChips(lookBar, current, counts);

  lookCount.textContent = `${totalAccessories(current)} kom · ${owned.length}/${ACCESSORIES.length} vrsta`;
  syncDropButton();
}

// One builder for the start screen and the in-arena palette, so a chip looks and
// behaves the same in both places: it reads the same wardrobe and picking one
// closes the palette in the HUD.
function renderAccessoryChips(container: HTMLElement, current: Wardrobe, counts: number[]): void {
  container.replaceChildren();

  const bare = document.createElement('button');
  bare.type = 'button';
  bare.className = current.look.accessory < 0 ? 'look-chip is-active' : 'look-chip';
  bare.textContent = '—';
  bare.title = 'Bez aksesoara';
  bare.setAttribute('aria-label', 'Bez aksesoara');
  bare.setAttribute('aria-pressed', current.look.accessory < 0 ? 'true' : 'false');
  bare.addEventListener('click', () => {
    chooseLook({ color: current.look.color, accessory: -1 });
    setLookBar(false);
  });
  container.appendChild(bare);

  for (const item of ACCESSORIES) {
    const copies = counts[item.id] ?? 0;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = ['look-chip', copies > 0 ? '' : 'is-locked', current.look.accessory === item.id ? 'is-active' : '']
      .filter(Boolean)
      .join(' ');
    button.textContent = item.glyph;
    button.title = copies > 0 ? `${item.name} ×${copies}` : `${item.name} — još nije nađen`;
    button.setAttribute('aria-label', button.title);
    button.disabled = copies < 1;
    button.setAttribute('aria-pressed', current.look.accessory === item.id ? 'true' : 'false');
    button.addEventListener('click', () => {
      chooseLook({ color: current.look.color, accessory: item.id });
      setLookBar(false);
    });

    // A second copy of the same accessory is worth showing: returning one
    // spends a copy, not a type.
    if (copies > 1) {
      const badge = document.createElement('span');
      badge.className = 'look-chip-count';
      badge.textContent = `×${copies}`;
      button.appendChild(badge);
    }

    container.appendChild(button);
  }
}

function scheduleWardrobeSave(): void {
  if (!sdk || !profile) {
    return;
  }

  window.clearTimeout(wardrobeSaveTimer);
  wardrobeSaveTimer = window.setTimeout(() => {
    void saveWardrobeNow();
  }, 1_500);
}

async function saveWardrobeNow(): Promise<void> {
  if (!sdk || !profile) {
    return;
  }

  const current = currentWardrobe();
  const signature = lookSignature(current);
  if (signature === lastSavedLook) {
    return;
  }

  const record = makeLookRecord(profile.id, current);
  const saved = await saveWardrobe(sdk, record);
  if (saved) {
    lastSavedLook = signature;
    writeLocalWardrobe(storage, record);
  }
}

async function loadLook(): Promise<void> {
  if (!sdk || !profile) {
    return;
  }

  const local = readLocalWardrobe(storage, profile.id);
  const remote = await loadWardrobe(sdk, profile.id);
  const merged = mergeWardrobe(local, remote);
  applyWardrobe(merged ?? defaultWardrobe(profile.id), false);
}

// The palette is built from the same list the bubble over a fish uses, so the
// glyph on a button and the glyph in the water cannot drift apart.
function buildEmoteBar(): void {
  EMOTE_GLYPHS.forEach((glyph, index) => {
    const label = EMOTE_LABELS[index] ?? 'Emocija';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'emote-btn';
    button.textContent = glyph;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => {
      game?.sendEmote(index);
      setEmoteBar(false);
    });
    emoteBar.appendChild(button);
  });
}

function setTouchMode(): void {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  if (coarse || navigator.maxTouchPoints > 0) {
    app.classList.add('touch-mode');
  }
}

function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return canvas.getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

function renderHall(records: readonly HallRecord[], emptyText = 'Još nema rezultata. Prvi rekord je tvoj.'): void {
  hofStart.replaceChildren();

  if (records.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'hof-empty';
    empty.textContent = emptyText;
    hofStart.appendChild(empty);
    return;
  }

  records.slice(0, HALL.limit).forEach((record, index) => {
    const row = document.createElement('div');
    row.className = index === 0 ? 'hof-row is-first' : 'hof-row';

    const rank = document.createElement('span');
    rank.className = 'hof-rank';
    rank.textContent = String(index + 1);

    const name = document.createElement('span');
    name.className = 'hof-name';
    name.textContent = record.username || 'Ribica';
    name.title = record.username || 'Ribica';

    const score = document.createElement('span');
    score.className = 'hof-score';
    score.textContent = String(record.score);

    row.append(rank, name, score);
    hofStart.appendChild(row);
  });
}

async function refreshHall(): Promise<void> {
  if (!sdk) {
    return;
  }

  try {
    const records = await loadHall(sdk, HALL.limit);
    renderHall(records);
  } catch {
    renderHall([], 'Hall of fame trenutno nije dostupan.');
  }
}

async function flushAndLoadHall(): Promise<void> {
  if (!sdk) {
    return;
  }

  try {
    await flushPending(sdk, storage);
  } catch {
    // A pending score is retried on the next open.
  }

  await refreshHall();
}

function currentHallRecord(): HallRecord | null {
  if (!game || !profile) {
    return null;
  }

  return makeHallRecord(profile.id, profile.username, game.currentScore, game.currentRunId);
}

function queueCurrentScore(): void {
  if (!game || !profile || game.currentScore <= 0) {
    return;
  }

  const now = performance.now();
  if (now - lastPendingAt < 1_000) {
    return;
  }

  lastPendingAt = now;
  const record = currentHallRecord();
  if (record) {
    queuePending(record, storage);
  }
}

// The run that still has to reach the server: none before the first pickup,
// and none again until the score beats what was already written.
function recordToSave(): HallRecord | null {
  const record = currentHallRecord();
  if (!record) {
    return null;
  }

  if (record.runId === savedRunId && record.score <= savedScore) {
    return null;
  }

  return record;
}

function markSaved(record: HallRecord): void {
  savedRunId = record.runId;
  savedScore = record.score;
}

// Keeps the run safe before the page can be killed: the pending record for the
// next open, where `localStorage` exists, and one insert for the server. A page
// that is only hidden still runs, so this settles even when `pagehide` never
// comes (a phone that drops the app from the background).
function persistRun(): void {
  if (!sdk) {
    return;
  }

  const record = recordToSave();
  if (!record) {
    return;
  }

  queuePending(record, storage);
  void sdk.insertValue(record).then(
    (reply) => {
      if (reply.ok) {
        markSaved(record);
        removePending(record.runId, storage);
      }
    },
    () => {
      // The pending record is written on the next open.
    },
  );
}

function updateLeaderboard(state: HudState): void {
  const signature = state.leaderboard
    .map((row) => `${row.profileId}:${row.score}:${row.color}:${row.self ? 1 : 0}:${row.username}`)
    .join('|');
  if (signature === lastLeaderSignature) {
    return;
  }
  lastLeaderSignature = signature;
  leaderList.replaceChildren();

  state.leaderboard.forEach((row, index) => {
    const item = document.createElement('li');
    item.className = row.self ? 'leader-row is-self' : 'leader-row';

    const place = document.createElement('span');
    place.className = 'leader-place';
    place.textContent = String(index + 1);

    const name = document.createElement('span');
    name.className = 'leader-name';
    name.title = row.username || 'Ribica';

    const dot = document.createElement('span');
    dot.className = 'leader-dot';
    dot.style.background = paletteCss(row.color);

    const label = document.createElement('span');
    label.textContent = row.self ? `${row.username || 'Ti'} · ti` : row.username || 'Ribica';

    name.append(dot, label);

    const score = document.createElement('span');
    score.className = 'leader-score';
    score.textContent = String(row.score);

    item.append(place, name, score);
    leaderList.appendChild(item);
  });
}

function handleHud(state: HudState): void {
  if (!state.running) {
    updateFind(null);
    syncDropButton();
    return;
  }

  hudScore.textContent = String(state.score);
  hudTime.textContent = formatTime(state.timeMs);
  hudRank.textContent = rankText(state.rank);
  const playerLabel = `${state.players} u toku`;
  hudPlayers.textContent = playerLabel;
  hudPlayersTwo.textContent = String(state.players);
  updateCombo(state);
  updateDash(state);
  syncDropButton(state.returnReadyInMs);
  updateFind(state.find);
  updateLeaderboard(state);
}

// The ring around the dash button fills up while the cooldown runs.
function updateDash(state: HudState): void {
  const ready = state.dashReadyInMs <= 0;
  actionButton.classList.toggle('is-ready', ready);
  const progress = ready ? 1 : 1 - state.dashReadyInMs / DASH.cooldownMs;
  actionButton.style.setProperty(
    '--dash',
    `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`,
  );
}

// The drop button follows the wardrobe: it works only while the fish wears an
// accessory it still has a copy of, its badge counts the copies and the ring
// shows the cooldown of a return.
function syncDropButton(readyInMs = 0): void {
  const current = currentWardrobe();
  const worn = current.look.accessory;
  const copies = worn >= 0 ? (accessoryCopies(current)[worn] ?? 0) : 0;
  const usable = copies > 0;

  dropButton.disabled = !usable;
  dropButton.classList.toggle('is-empty', !usable);
  dropCount.textContent = copies > 1 ? `×${copies}` : '';
  const label = usable
    ? `Vrati ${accessoryName(worn)} u potok (+${RULES.returnScore})`
    : 'Nemaš aksesoar da vratiš';
  dropButton.title = label;
  dropButton.setAttribute('aria-label', label);

  const progress = readyInMs <= 0 ? 1 : 1 - readyInMs / RETURN.cooldownMs;
  dropButton.style.setProperty(
    '--drop',
    `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`,
  );
  dropButton.classList.toggle('is-ready', usable && readyInMs <= 0);
}

// A chain of one pays the same as a lone drop, so the chip only appears once
// the second drop lands.
function updateCombo(state: HudState): void {
  if (state.combo.chain < 2) {
    hudCombo.classList.add('is-hidden');
    return;
  }

  hudCombo.classList.remove('is-hidden');
  hudComboX.textContent = `×${state.combo.multiplier}`;
  hudComboChain.textContent = `${state.combo.chain} u nizu`;
  const left = Math.min(1, Math.max(0, state.combo.remainingMs / RULES.comboWindowMs));
  hudCombo.style.setProperty('--combo-left', `${Math.round(left * 100)}%`);
}

// The chip that names the accessory on the water: an arrow that keeps pointing
// at it, how far it is, and a bar that drains as its time runs out.
function updateFind(find: FindHint | null): void {
  if (!find) {
    hudFind.classList.add('is-hidden');
    return;
  }

  hudFind.classList.remove('is-hidden');
  hudFindArrow.style.transform = `rotate(${find.angle}rad)`;
  hudFindName.textContent = accessoryName(find.accessory);
  hudFindDistance.textContent = formatDistance(find.distance);
  const left = Math.min(1, Math.max(0, find.remainingMs / FINDS.lifetimeMs));
  hudFind.style.setProperty('--find-left', `${Math.round(left * 100)}%`);
}

function setLiveUi(active: boolean): void {
  setEmoteBar(false);
  setChatBar(false);
  setLookBar(false);
  chatInput.value = '';
  syncChatCount();

  if (active) {
    startScreen.classList.add('is-hidden');
    hud.classList.remove('is-hidden');
    hud.setAttribute('aria-hidden', 'false');
    leaderboard.classList.remove('is-open');
    boardButton.setAttribute('aria-expanded', 'false');
  } else {
    hud.classList.add('is-hidden');
    hud.setAttribute('aria-hidden', 'true');
    startScreen.classList.remove('is-hidden');
    leaderboard.classList.remove('is-open');
    boardButton.setAttribute('aria-expanded', 'false');
  }
}

function handleJoinFailure(reply: PotokError): void {
  setLiveUi(false);

  switch (reply.error) {
    case 'not_a_member':
      // The viewer can join the group in another tab and press the button
      // again, so it stays enabled; only the message changes.
      setStartStatus('Samo članovi grupe mogu da uđu u potok. Pridruži se grupi pa pokušaj ponovo.');
      setJoinButton('Pokušaj ponovo', false);
      break;
    case 'unavailable':
      setStartStatus('Igra radi na stranici grupe, ne u pregledu ili mapi.');
      setJoinButton('Otvori stranicu grupe', true);
      break;
    case 'rate_limited':
      setStartStatus('Previše pokušaja. Sačekaj trenutak pa pokušaj ponovo.');
      setJoinButton('Pokušaj ponovo', false);
      break;
    case 'disconnected':
      setStartStatus('Veza se prekinula. Pokušaj ponovo.');
      setJoinButton('Pokušaj ponovo', false);
      break;
    default:
      setStartStatus(reply.message ?? 'Ne mogu da uđem u potok.');
      setJoinButton('Pokušaj ponovo', false);
      break;
  }
}

async function openLogin(): Promise<void> {
  if (!sdk) {
    return;
  }

  try {
    const reply = await sdk.openLogin();
    if (!reply.ok) {
      setStartStatus(reply.message ?? 'Prijava trenutno nije dostupna.');
    }
  } catch {
    setStartStatus('Prijava trenutno nije dostupna.');
  }
}

async function joinGame(): Promise<void> {
  if (!sdk || !game || !profile || guestMode || joining || leaving) {
    return;
  }

  joining = true;
  setStartStatus('');
  setJoinButton('Ulazim u potok…', true);
  // The join click is the gesture that lets the stream start.
  audio.unlock();

  unsubPresence?.();
  unsubBroadcast?.();
  unsubPresence = sdk.onPresence((profiles) => {
    if (liveJoined) {
      game?.setPresence(profiles);
    }
  });
  unsubBroadcast = sdk.onBroadcast((message) => {
    if (liveJoined) {
      game?.handleMessage(message.data, message);
    }
  });

  try {
    const reply = await sdk.joinLive();
    if (!reply.ok) {
      unsubPresence?.();
      unsubBroadcast?.();
      unsubPresence = null;
      unsubBroadcast = null;
      joining = false;
      handleJoinFailure(reply);
      return;
    }

    liveJoined = true;

    game.setPresence(reply.profiles);
    game.setLook(currentWardrobe().look);
    game.start({ id: profile.id, username: profile.username });
    setLiveUi(true);
    setJoinButton('Uđi u potok', false);
    joining = false;
  } catch {
    if (liveJoined) {
      liveJoined = false;
      game?.stop();
      try {
        await sdk.leaveLive();
      } catch {
        // The page can still recover on the next boot.
      }
    }
    unsubPresence?.();
    unsubBroadcast?.();
    unsubPresence = null;
    unsubBroadcast = null;
    joining = false;
    setLiveUi(false);
    setStartStatus('Veza se prekinula. Pokušaj ponovo.');
    setJoinButton('Pokušaj ponovo', false);
  }
}

async function leaveGame(): Promise<void> {
  if (!sdk || !game || leaving || !liveJoined) {
    return;
  }

  leaving = true;
  leaveButton.disabled = true;
  const record = recordToSave();

  liveJoined = false;
  game.stop();
  audio.suspend();
  setLiveUi(false);
  setJoinButton('Čuvam rezultat…', true);

  unsubPresence?.();
  unsubBroadcast?.();
  unsubPresence = null;
  unsubBroadcast = null;

  try {
    await sdk.leaveLive();
  } catch {
    // The server drops the page from the room anyway.
  }

  if (record) {
    const saved = await saveScore(sdk, record, storage);
    if (saved) {
      markSaved(record);
    } else {
      showToast(
        storage
          ? 'Rezultat je sačuvan lokalno i biće upisan pri sledećem otvaranju.'
          : 'Rezultat nije upisan jer se veza prekinula. Ostaje samo u ovoj sesiji.',
      );
    }
  }

  await refreshHall();
  await saveWardrobeNow();

  leaveButton.disabled = false;
  setJoinButton('Uđi ponovo', false);
  setStartStatus('');
  leaving = false;
}

function handleSendFailure(reply: PotokError): void {
  if (reply.error === 'rate_limited') {
    return;
  }

  if (reply.error === 'invalid_value') {
    console.warn('[potok] live message refused', reply.message);
    return;
  }

  if (reply.error === 'disconnected') {
    const now = performance.now();
    if (now - lastNetToast > 6_000) {
      lastNetToast = now;
      showToast('Veza se obnavlja…');
    }
    scheduleRejoin();
    return;
  }

  if (reply.error === 'not_a_member' || reply.error === 'unavailable') {
    showToast(reply.message ?? 'Live soba više nije dostupna.');
  }
}

function scheduleRejoin(): void {
  if (!sdk || !liveJoined || reconnecting) {
    return;
  }

  reconnecting = true;
  window.clearTimeout(reconnectTimer);
  reconnectTimer = window.setTimeout(() => {
    void (async () => {
      if (!sdk || !liveJoined) {
        reconnecting = false;
        return;
      }

      try {
        const reply = await sdk.joinLive();
        if (reply.ok) {
          game?.setPresence(reply.profiles);
        } else if (reply.error === 'not_a_member' || reply.error === 'unavailable') {
          showToast(reply.message ?? 'Live soba više nije dostupna.');
        }
      } catch {
        // The next state message will try again.
      } finally {
        reconnecting = false;
      }
    })();
  }, 2_000);
}

function sendLive(message: LiveMsg): void {
  if (!sdk || !liveJoined) {
    return;
  }

  const now = performance.now();
  tokenBucket = Math.min(
    NET.bucketSize,
    tokenBucket + ((now - tokenAt) * NET.maxSendPerSecond) / 1000,
  );
  tokenAt = now;

  if (tokenBucket < 1) {
    return;
  }
  tokenBucket -= 1;

  try {
    void sdk.broadcast(message).then(
      (reply) => {
        if (!reply.ok) {
          handleSendFailure(reply);
        }
      },
      () => {
        handleSendFailure({ ok: false, error: 'disconnected' });
      },
    );
  } catch {
    handleSendFailure({ ok: false, error: 'disconnected' });
  }
}

function handlePageHide(): void {
  if (!sdk || !liveJoined || !game) {
    return;
  }

  persistRun();
  void saveWardrobeNow();
  void sdk.leaveLive();
}

function handleVisibility(): void {
  if (!game) {
    return;
  }

  if (document.hidden) {
    persistRun();
    void saveWardrobeNow();
    audio.suspend();
    game.setPaused(true);
    return;
  }

  game.setPaused(false);
  game.clearInput();

  if (!sdk || !liveJoined) {
    return;
  }

  audio.unlock();

  void sdk.joinLive().then(
    (reply) => {
      if (reply.ok) {
        game?.setPresence(reply.profiles);
      }
    },
    () => {
      // The next state message will retry.
    },
  );
}

function wireUi(): void {
  setTouchMode();
  buildEmoteBar();
  syncChatCount();

  joinButton.addEventListener('click', () => {
    if (guestMode) {
      void openLogin();
      return;
    }
    void joinGame();
  });

  leaveButton.addEventListener('click', () => {
    void leaveGame();
  });

  boardButton.addEventListener('click', () => {
    const open = leaderboard.classList.toggle('is-open');
    boardButton.setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  emoteButton.addEventListener('click', () => {
    setEmoteBar(!emoteBar.classList.contains('is-open'));
  });

  chatButton.addEventListener('click', () => {
    setChatBar(!chatForm.classList.contains('is-open'));
  });

  // The wardrobe of the arena, so an accessory can be changed mid-game.
  lookButton.addEventListener('click', () => {
    setLookBar(!lookBar.classList.contains('is-open'));
  });

  chatForm.addEventListener('submit', (event) => {
    event.preventDefault();
    sendChatMessage();
  });

  chatInput.addEventListener('input', syncChatCount);

  chatInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') {
      return;
    }

    // Escape closes the field, not whatever the window handler would do with it.
    event.stopPropagation();
    chatInput.value = '';
    syncChatCount();
    setChatBar(false);
  });

  soundButton.addEventListener('click', () => {
    audio.unlock();
    setAudioMuted(!audio.isMuted);
  });

  // A dash should answer the finger immediately, so it fires on the press; a
  // finger that stays down keeps it firing whenever the cooldown ends.
  actionButton.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    actionButton.setPointerCapture(event.pointerId);
    game?.dash();
    game?.setDashHeld(true);
  });

  actionButton.addEventListener('pointerup', () => {
    game?.setDashHeld(false);
  });

  actionButton.addEventListener('pointercancel', () => {
    game?.setDashHeld(false);
  });

  // Capture can be lost without a `pointerup`, and a stuck hold would dash
  // forever, so the release follows that too.
  actionButton.addEventListener('lostpointercapture', () => {
    game?.setDashHeld(false);
  });

  // One press, one return: nothing is held here.
  dropButton.addEventListener('click', () => {
    dropAccessory();
  });

  // Digits pick an emote without opening the palette, for players on a keyboard;
  // `T` opens the message field.
  window.addEventListener('keydown', (event) => {
    if (!liveJoined || event.ctrlKey || event.metaKey || event.altKey || event.repeat) {
      return;
    }

    // Letters typed into the message field are not shortcuts.
    if (isTypingTarget(event.target)) {
      return;
    }

    if (event.code === 'KeyT') {
      event.preventDefault();
      setChatBar(true);
      return;
    }

    if (event.code === 'KeyF') {
      event.preventDefault();
      dropAccessory();
      return;
    }

    if (event.code === 'KeyC') {
      event.preventDefault();
      setLookBar(!lookBar.classList.contains('is-open'));
      return;
    }

    if (event.code === 'Escape') {
      // Escape closes the palette and gives the keyboard back to the arena.
      setLookBar(false);
      return;
    }

    const index = Number.parseInt(event.key, 10) - 1;
    if (Number.isInteger(index) && index >= 0 && index < EMOTE_GLYPHS.length) {
      game?.sendEmote(index);
    }
  });

  if (!document.fullscreenEnabled) {
    fullscreenButton.classList.add('is-hidden');
  } else {
    fullscreenButton.addEventListener('click', () => {
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
      } else {
        void document.documentElement.requestFullscreen().catch(() => {
          showToast('Ceo ekran nije dostupan u ovom pregledu.');
        });
      }
    });
  }

  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('blur', () => game?.clearInput());
}

async function boot(): Promise<void> {
  if (!('potok' in window) || !window.potok) {
    setStartStatus('Ova aplikacija radi unutar Potoka.');
    setJoinButton('Potok nije dostupan', true);
    return;
  }

  sdk = window.potok;
  storage = safeLocalStorage();
  wireUi();
  audio.setMuted(readAudioMuted());
  syncSoundButton();

  if (!isWebGLAvailable()) {
    setStartStatus('Tvoj pregledač ne podržava WebGL, pa potok ne može da se prikaže.');
    setJoinButton('WebGL nije dostupan', true);
    await flushAndLoadHall();
    return;
  }

  let groupId: number | null = null;
  let signedIn = true;
  try {
    const [currentProfile, groupReply] = await Promise.all([
      sdk.getCurrentProfile().catch(() => null),
      sdk.getGroup().catch(() => null),
    ]);

    profile = currentProfile;
    if (groupReply?.ok) {
      groupId = groupReply.group.id;
      groupName = groupReply.group.name || groupName;
      signedIn = groupReply.group.signed_in;
    }
  } catch {
    profile = null;
  }

  groupNameElement.textContent = groupName;
  hudRoom.textContent = groupName;
  renderLook();

  const seed = hashString(`potok-arena:${groupId ?? 'local'}`);
  try {
    game = new PotokGame({
      host: sceneHost,
      joystickBase: joystick,
      joystickKnob,
      seed,
      send: sendLive,
      onHud: handleHud,
      onScore: () => queueCurrentScore(),
      onSound: (sound, detail) => {
        audio.unlock();
        audio.play(sound, detail);
      },
      onFind: (accessory) => {
        const base = currentWardrobe();
        const copies = accessoryCopies(base)[accessory] ?? 0;
        applyWardrobe(
          {
            ...findAccessory(base, accessory),
            look: { color: base.look.color, accessory },
            at: new Date().toISOString(),
          },
          true,
        );
        showToast(
          copies > 0
            ? `Još jedan: ${accessoryName(accessory)} (×${copies + 1})`
            : `Novi aksesoar: ${accessoryName(accessory)}`,
        );
      },
      onHook: () => {
        showToast(`Pecaroš te upecao! −${RULES.baitPenalty} · kloni se mamaca.`);
      },
      onError: showToast,
    });
  } catch {
    setStartStatus('Scena nije mogla da se pokrene. Pokušaj da osvežiš stranicu.');
    setJoinButton('Scena nije dostupna', true);
    await flushAndLoadHall();
    return;
  }

  game.setLook(currentWardrobe().look);
  await flushAndLoadHall();
  void loadLook();

  sdk.onNewValue((value) => {
    const data = value.data;
    if (data && data.kind === 'hiscore' && !startScreen.classList.contains('is-hidden')) {
      window.clearTimeout(hallRefreshTimer);
      hallRefreshTimer = window.setTimeout(() => void refreshHall(), 600);
    }
  });

  if (!profile || !signedIn) {
    guestMode = true;
    setStartStatus('Prijavi se da bi ušao u potok.');
    setJoinButton('Prijavi se', false);
    return;
  }

  setStartStatus('');
  setJoinButton('Uđi u potok', false);
}

void boot();
