import type {
  PotokError,
  PotokProfile,
  PotokSdk,
} from './potok';
import { HALL, NET } from './game/config';
import { playerColorCss } from './game/fish';
import { PotokGame, type HudState } from './game/game';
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
const leaderList = byId<HTMLOListElement>('leader-list');
const leaderboard = byId<HTMLElement>('leaderboard');
const boardButton = byId<HTMLButtonElement>('btn-board');
const fullscreenButton = byId<HTMLButtonElement>('btn-fullscreen');
const leaveButton = byId<HTMLButtonElement>('btn-leave');
const toastElement = byId<HTMLDivElement>('toast');
const joystick = byId<HTMLDivElement>('joystick');
const joystickKnob = byId<HTMLDivElement>('joystick-knob');

let sdk: PotokSdk | null = null;
let storage: StorageLike | null = null;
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
    .map((row) => `${row.profileId}:${row.score}:${row.self ? 1 : 0}:${row.username}`)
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
    dot.style.background = playerColorCss(row.profileId);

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
    return;
  }

  hudScore.textContent = String(state.score);
  hudTime.textContent = formatTime(state.timeMs);
  hudRank.textContent = rankText(state.rank);
  const playerLabel = `${state.players} u toku`;
  hudPlayers.textContent = playerLabel;
  hudPlayersTwo.textContent = String(state.players);
  updateLeaderboard(state);
}

function setLiveUi(active: boolean): void {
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
  void sdk.leaveLive();
}

function handleVisibility(): void {
  if (!game) {
    return;
  }

  if (document.hidden) {
    persistRun();
    game.setPaused(true);
    return;
  }

  game.setPaused(false);
  game.clearInput();

  if (!sdk || !liveJoined) {
    return;
  }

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
      onError: showToast,
    });
  } catch {
    setStartStatus('Scena nije mogla da se pokrene. Pokušaj da osvežiš stranicu.');
    setJoinButton('Scena nije dostupna', true);
    await flushAndLoadHall();
    return;
  }

  await flushAndLoadHall();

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
