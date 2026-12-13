// app.js: AOM (ACE Open Music) — Modern Spotify-style local WebGPU studio with grain, adaptive vibrance, IndexedDB library & async queue
import {
  getProfile,
  getProfileTotalBytes,
  inspectCache,
  ensureAllModels,
  inspectLyricModel,
  ensureLyricModel,
  clearCache,
} from './opfs-cache.js';
import {
  makeCoverSpec,
  coverStyle,
  saveTrack,
  getAllTracks,
  updateTrack,
  deleteTrack,
  getTrackAudioBlob,
  getAllPlaylists,
  savePlaylist,
  deletePlaylist,
  loadPrefs,
  savePrefs,
} from './library-db.js';

const PRESETS = [
  {
    label: 'Linkin Park Rock',
    bpmHint: '110 BPM · Nu-Metal',
    bg: 'linear-gradient(135deg, #e11d48 0%, #ea580c 58%, #f59e0b 100%)',
    title: 'Break the Chain',
    caption:
      '2000s alternative rock and nu-metal in the style of Linkin Park: moody piano intro, drop-D power chord guitars, punchy hip-hop groove rock drums, emotional soaring clean male rock vocals on the chorus, 110 BPM, polished studio mix',
    lyrics:
      '[Verse 1]\nStatic on the radio, neon in the rain\nRunning from the silence trying to break the chain\n[Chorus]\nTurn the lights up higher, we are wide awake\nEvery single wall they built is ours to break!',
  },
  {
    label: 'Cyberpunk Synth',
    bpmHint: '124 BPM · Synthwave',
    bg: 'linear-gradient(135deg, #06b6d4 0%, #6366f1 55%, #ec4899 100%)',
    title: 'Neon Horizon',
    caption:
      'driving dark cyberpunk synthwave instrumental: pulsing analog bassline, shimmering arpeggiators, punchy 80s gated snare, soaring lead synth melody, 124 BPM',
    lyrics: '',
  },
  {
    label: 'Lo-Fi Velvet',
    bpmHint: '82 BPM · Chillhop',
    bg: 'linear-gradient(135deg, #7c3aed 0%, #db2777 60%, #fb7185 100%)',
    title: 'Rainy Coffee',
    caption:
      'warm dusty lo-fi hip-hop instrumental: Rhodes electric piano chords, vinyl crackle, soft brushed snare, mellow upright bass, late night rain mood, 82 BPM',
    lyrics: '',
  },
  {
    label: 'Heavy Metalcore',
    bpmHint: '150 BPM · Metal',
    bg: 'linear-gradient(135deg, #991b1b 0%, #dc2626 52%, #f97316 100%)',
    title: 'Iron Sky',
    caption:
      'modern heavy metalcore: downtuned guitars, chugging riffs, double-kick drums, aggressive shouted verses and huge melodic chorus, 150 BPM, raw studio production',
    lyrics:
      '[Verse 1]\nSteel against the thunder, fire in the sky\nStanding on the edge and we refuse to die\n[Chorus]\nRaise your hands up high, let the engines roar\nNothing left to hold us down anymore!',
  },
  {
    label: 'Acoustic Folk',
    bpmHint: '94 BPM · Indie',
    bg: 'linear-gradient(135deg, #059669 0%, #0d9488 52%, #eab308 100%)',
    title: 'Golden Hours',
    caption:
      'warm indie acoustic folk ballad: fingerpicked steel-string guitar, gentle cello swell, intimate warm female vocal, campfire storytelling mood, 94 BPM',
    lyrics:
      '[Verse 1]\nMorning light across the wooden floor\nCoffee steam and footsteps by the door\n[Chorus]\nHold on to the quiet while it stays\nGolden hours fade to silver days',
  },
];

const $ = (id) => document.getElementById(id);

const audioEl = $('audioEl');
const hwDot = $('hwDot');
const hwText = $('hwText');
const cacheMiniText = $('cacheMiniText');
const sidebarDlBar = $('sidebarDlBar');
const sidebarDlFill = $('sidebarDlFill');
const openModelsBtn = $('openModelsBtn');
const quickDownloadBtn = $('quickDownloadBtn');
const installAppBtn = $('installAppBtn');
const modelProfileSelect = $('modelProfileSelect');
const dlModelsQueueBtn = $('dlModelsQueueBtn');
const clearQueueBtn = $('clearQueueBtn');
const clearCacheBtn = $('clearCacheBtn');
const dlCard = $('dlCard');
const dlTitle = $('dlTitle');
const dlPct = $('dlPct');
const dlFill = $('dlFill');
const dlSub = $('dlSub');
const cancelDlBtn = $('cancelDlBtn');

const navLibraryCount = $('navLibraryCount');
const navLikedCount = $('navLikedCount');
const navQueueCount = $('navQueueCount');
const mobQueueBadge = $('mobQueueBadge');
const playlistNav = $('playlistNav');
const newPlaylistBtn = $('newPlaylistBtn');
const searchInput = $('searchInput');
const liveJobPill = $('liveJobPill');
const liveJobText = $('liveJobText');

// Studio
const presetBar = $('presetBar');
const titleInput = $('titleInput');
const captionInput = $('captionInput');
const lyricsInput = $('lyricsInput');
const clearLyricsBtn = $('clearLyricsBtn');
const autoLyricsBtn = $('autoLyricsBtn');
const lyricAiBar = $('lyricAiBar');
const lyricAiText = $('lyricAiText');
const lyricAiPct = $('lyricAiPct');
const lyricAiFill = $('lyricAiFill');
const durSlider = $('durSlider');
const durVal = $('durVal');
const qualitySelect = $('qualitySelect');
const qualVal = $('qualVal');
const seedInput = $('seedInput');
const queueSongBtn = $('queueSongBtn');
const recentShelf = $('recentShelf');
const recentGrid = $('recentGrid');
const seeAllBtn = $('seeAllBtn');

// Library / Collection
const collectionHero = $('collectionHero');
const collectionArt = $('collectionArt');
const collectionType = $('collectionType');
const collectionTitle = $('collectionTitle');
const collectionMeta = $('collectionMeta');
const playCollectionBtn = $('playCollectionBtn');
const shuffleCollectionBtn = $('shuffleCollectionBtn');
const deletePlaylistBtn = $('deletePlaylistBtn');
const trackTableHead = $('trackTableHead');
const trackList = $('trackList');
const emptyLibrary = $('emptyLibrary');
const emptyTitle = $('emptyTitle');
const emptySub = $('emptySub');
const emptyCreateBtn = $('emptyCreateBtn');

// Queue
const queueList = $('queueList');
const emptyQueue = $('emptyQueue');
const logPre = $('logPre');

// Right Sidebar Now Playing
const expandNpBtn = $('expandNpBtn');
const sideCover = $('sideCover');
const sideCoverEmpty = $('sideCoverEmpty');
const sideTitle = $('sideTitle');
const sideSub = $('sideSub');
const sideLikeBtn = $('sideLikeBtn');
const sideTags = $('sideTags');
const sideLyrics = $('sideLyrics');
const sideQueueWrap = $('sideQueueWrap');
const sideQueueMini = $('sideQueueMini');

// Bottom Player
const playerBar = $('playerBar');
const playerNowTrigger = $('playerNowTrigger');
const playerCover = $('playerCover');
const playerTitle = $('playerTitle');
const playerSub = $('playerSub');
const playerLikeBtn = $('playerLikeBtn');
const shuffleBtn = $('shuffleBtn');
const prevBtn = $('prevBtn');
const playPauseBtn = $('playPauseBtn');
const playPauseIcon = $('playPauseIcon');
const nextBtn = $('nextBtn');
const repeatBtn = $('repeatBtn');
const timeNow = $('timeNow');
const timeTotal = $('timeTotal');
const seekBar = $('seekBar');
const seekFill = $('seekFill');
const seekThumb = $('seekThumb');
const lyricsDrawerBtn = $('lyricsDrawerBtn');
const playerDownloadBtn = $('playerDownloadBtn');
const volSlider = $('volSlider');

// Fullscreen Now Playing Overlay
const npOverlay = $('npOverlay');
const npBackdrop = $('npBackdrop');
const closeNpBtn = $('closeNpBtn');
const npCover = $('npCover');
const npVisCanvas = $('npVisCanvas');
const npTitle = $('npTitle');
const npTags = $('npTags');
const npPrompt = $('npPrompt');
const npLyrics = $('npLyrics');

// Modal & Toast
const modalBackdrop = $('modalBackdrop');
const modalTitle = $('modalTitle');
const modalBody = $('modalBody');
const closeModalBtn = $('closeModalBtn');
const toastStack = $('toastStack');

const ICON_PLAY = '<path d="M8 5.14v14l11-7-11-7z"/>';
const ICON_PAUSE = '<path d="M6 5h4v14H6zm8 0h4v14h-4z"/>';

// State
let webgpuReady = false;
let isMobileGpu = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
let activeProfileId = isMobileGpu ? 'mobile' : 'desktop';
let tracks = [];
let playlists = [];
let currentView = 'studio';
let searchQuery = '';

let playQueue = [];
let playQueueIdx = -1;
let currentTrackId = null;
let currentObjectUrl = null;
let shuffleOn = false;
let repeatMode = 'off';

const renderQueue = [];
let isProcessingQueue = false;
let activeWorker = null;
let activeWorkerReject = null;
let activeAbort = null;
let isDownloading = false;
let wakeLock = null;

let audioCtx = null;
let analyser = null;
let visRaf = null;

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function fmtBytes(b) {
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(0)} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  return `${(b / 1024 ** 3).toFixed(2)} GB`;
}

function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function log(line) {
  const ts = new Date().toLocaleTimeString();
  logPre.textContent += `[${ts}] ${line}\n`;
  logPre.scrollTop = logPre.scrollHeight;
}

function toast(text, actionLabel = null, onAction = null) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(text)}</span>`;
  if (actionLabel && onAction) {
    const btn = document.createElement('button');
    btn.className = 'btn-primary-glow sm';
    btn.textContent = actionLabel;
    btn.onclick = () => {
      onAction();
      el.remove();
    };
    el.appendChild(btn);
  }
  toastStack.appendChild(el);
  setTimeout(() => el.remove(), actionLabel ? 7000 : 3800);
}

function setAmbientWash(c1, c2, c3) {
  document.documentElement.style.setProperty('--wash-1', c1 || '#ff2a85');
  document.documentElement.style.setProperty('--wash-2', c2 || '#7c3aed');
  document.documentElement.style.setProperty('--wash-3', c3 || '#ff6238');
}

function encodeWav(interleavedFloat32, sampleRate = 48000, channels = 2) {
  const nSamples = interleavedFloat32.length;
  const bytesPerSample = 2;
  const dataSize = nSamples * bytesPerSample;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let off = 44;
  for (let i = 0; i < nSamples; i++) {
    const s = Math.max(-1, Math.min(1, interleavedFloat32[i]));
    view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    off += 2;
  }
  return new Blob([buf], { type: 'audio/wav' });
}

// Hardware & Cache
async function detectHardware() {
  const hasJspi = typeof WebAssembly !== 'undefined' && typeof WebAssembly.Suspending === 'function';
  if (!navigator.gpu) {
    hwDot.className = 'dot err';
    hwText.textContent = 'WebGPU unavailable';
    return;
  }
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      hwDot.className = 'dot err';
      hwText.textContent = 'No GPU adapter';
      return;
    }
    const info = adapter.info || {};
    const name = info.description || info.device || info.architecture || info.vendor || 'WebGPU Ready';
    if (!hasJspi) {
      hwDot.className = 'dot err';
      hwText.textContent = 'Missing WASM JSPI';
      return;
    }
    webgpuReady = true;
    hwDot.className = 'dot ok';
    hwText.textContent = name;
    const feats = adapter.features ? [...adapter.features] : [];
    const maxBuf = adapter.limits?.maxBufferSize || 0;
    const safeMode = !(maxBuf > (2 * 1024 ** 3) && (info.vendor === 'nvidia' || info.vendor === 'amd'));
    if (safeMode || maxBuf <= 2 * 1024 ** 3) {
      isMobileGpu = true;
      const prefs = loadPrefs();
      if (!prefs.modelProfile) {
        activeProfileId = 'mobile';
        modelProfileSelect.value = 'mobile';
        refreshCacheUI();
      }
    }
    log(
      `WebGPU ready: ${name} (vendor=${info.vendor || '?'} arch=${info.architecture || '?'} maxBuf=${fmtBytes(maxBuf)} sg=${info.subgroupMinSize || '?'}-${info.subgroupMaxSize || '?'} f16=${feats.includes('shader-f16')} mode=${safeMode ? 'safe-compat' : 'fast-discrete'} profile=${activeProfileId})`
    );
  } catch (err) {
    hwDot.className = 'dot err';
    hwText.textContent = `GPU error: ${err.message}`;
  }
}

async function refreshCacheUI() {
  const prof = getProfile(activeProfileId);
  const totalBytes = getProfileTotalBytes(activeProfileId);
  const st = await inspectCache(activeProfileId);
  if (!st.supported) {
    cacheMiniText.textContent = 'OPFS unsupported';
    return st;
  }
  if (st.ready) {
    cacheMiniText.textContent = `${prof.shortLabel} · ${fmtBytes(st.cachedBytes)}`;
    quickDownloadBtn.hidden = true;
    clearCacheBtn.hidden = false;
    dlModelsQueueBtn.textContent = `${prof.shortLabel} Cached (${fmtBytes(totalBytes)})`;
    dlModelsQueueBtn.disabled = true;
  } else {
    const partial = st.cachedBytes > 0;
    cacheMiniText.textContent = `${fmtBytes(st.cachedBytes)} / ${fmtBytes(totalBytes)}`;
    quickDownloadBtn.hidden = false;
    quickDownloadBtn.textContent = partial ? 'Resume Download' : `Download (${fmtBytes(totalBytes)})`;
    clearCacheBtn.hidden = !partial;
    dlModelsQueueBtn.textContent = partial
      ? `Resume ${prof.shortLabel} (${fmtBytes(totalBytes - st.cachedBytes)} left)`
      : `Download ${prof.shortLabel} (${fmtBytes(totalBytes)})`;
    dlModelsQueueBtn.disabled = false;
  }
  return st;
}

async function ensureModelsWithUI() {
  if (isDownloading) return;
  const st = await inspectCache(activeProfileId);
  if (st.ready) return;

  isDownloading = true;
  dlCard.hidden = false;
  sidebarDlBar.hidden = false;
  quickDownloadBtn.disabled = true;
  dlModelsQueueBtn.disabled = true;
  activeAbort = new AbortController();

  try {
    await ensureAllModels(activeProfileId, (p) => {
      const pct = (p.totalDone / p.totalSize) * 100;
      dlFill.style.width = `${pct.toFixed(1)}%`;
      sidebarDlFill.style.width = `${pct.toFixed(1)}%`;
      dlPct.textContent = `${pct.toFixed(1)}%`;
      const speed = p.speedBps > 0 ? ` · ${fmtBytes(p.speedBps)}/s` : '';
      dlTitle.textContent = p.status === 'cached' ? `${p.file.label} (cached)` : `Downloading ${p.file.name}…`;
      dlSub.textContent = `${fmtBytes(p.totalDone)} / ${fmtBytes(p.totalSize)}${speed}`;
      cacheMiniText.textContent = `Downloading ${pct.toFixed(0)}%`;
    }, activeAbort.signal);
    log(`All 3 ${getProfile(activeProfileId).shortLabel} GGUF models verified in OPFS.`);
    toast('Models cached locally — works offline!');
  } catch (err) {
    if (err.name === 'AbortError') {
      log('Model download paused (progress saved in OPFS for resume).');
      toast('Download paused — click Resume anytime');
    } else {
      log(`Download error: ${err.message}`);
      toast(`Download failed: ${err.message}`);
    }
    throw err;
  } finally {
    isDownloading = false;
    activeAbort = null;
    dlCard.hidden = true;
    sidebarDlBar.hidden = true;
    quickDownloadBtn.disabled = false;
    await refreshCacheUI();
  }
}

// Navigation
function setView(view) {
  currentView = view;
  document.querySelectorAll('.rail-btn, .lib-row[data-view], .mob-tab').forEach((el) => {
    el.classList.toggle('active', el.dataset.view === view);
  });
  document.querySelectorAll('.lib-row[data-pl-id]').forEach((el) => {
    el.classList.toggle('active', `playlist:${el.dataset.plId}` === view);
  });

  const isCollection = view === 'library' || view === 'liked' || view.startsWith('playlist:');
  $('view-studio').classList.toggle('active', view === 'studio');
  $('view-library').classList.toggle('active', isCollection);
  $('view-queue').classList.toggle('active', view === 'queue');

  if (isCollection) renderCollectionView();
  if (view === 'queue') renderQueueView();
  if (view === 'studio') renderRecentShelf();
}

// Library & Playlists
function getActiveCollectionTracks() {
  let list = tracks;
  if (currentView === 'liked') {
    list = tracks.filter((t) => t.liked);
  } else if (currentView.startsWith('playlist:')) {
    const plId = currentView.slice('playlist:'.length);
    const pl = playlists.find((p) => p.id === plId);
    const idMap = new Map(tracks.map((t) => [t.id, t]));
    list = (pl?.trackIds || []).map((id) => idMap.get(id)).filter(Boolean);
  }
  const q = searchQuery.trim().toLowerCase();
  if (q) {
    list = list.filter(
      (t) =>
        (t.title || '').toLowerCase().includes(q) ||
        (t.caption || '').toLowerCase().includes(q) ||
        (t.lyrics || '').toLowerCase().includes(q)
    );
  }
  return list;
}

function updateCounts() {
  navLibraryCount.textContent = String(tracks.length);
  navLikedCount.textContent = String(tracks.filter((t) => t.liked).length);
  const pending = renderQueue.filter((j) => j.status === 'queued' || j.status === 'running').length;
  navQueueCount.textContent = String(pending);
  navQueueCount.hidden = pending === 0;
  mobQueueBadge.textContent = pending > 0 ? `(${pending})` : '';
  mobQueueBadge.hidden = pending === 0;
}

function renderPlaylistSidebar() {
  playlistNav.innerHTML = '';
  for (const pl of playlists) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lib-row' + (currentView === `playlist:${pl.id}` ? ' active' : '');
    btn.dataset.plId = pl.id;
    btn.innerHTML = `
      <div class="lib-thumb textured" style="background:linear-gradient(135deg, ${esc(pl.color || '#ff2a85')} 0%, #3b0764 100%)">
        <svg viewBox="0 0 24 24"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>
      </div>
      <div class="lib-meta">
        <div class="lib-name">${esc(pl.name)}</div>
        <div class="lib-sub">Playlist · ${pl.trackIds.length} songs</div>
      </div>
    `;
    btn.onclick = () => setView(`playlist:${pl.id}`);
    playlistNav.appendChild(btn);
  }
}

function renderRecentShelf() {
  if (!tracks.length) {
    recentShelf.hidden = true;
    return;
  }
  recentShelf.hidden = false;
  recentGrid.innerHTML = '';
  for (const t of tracks.slice(0, 8)) {
    const playingThis = currentTrackId === t.id && !audioEl.paused;
    const card = document.createElement('div');
    card.className = 'album-card' + (playingThis ? ' is-playing' : '');
    card.innerHTML = `
      <div class="album-art textured" style="background:${coverStyle(t.cover)}">
        <div class="vinyl-sheen"></div>
        <button class="card-fab" type="button" aria-label="Play ${esc(t.title)}">
          <svg viewBox="0 0 24 24">${playingThis ? ICON_PAUSE : ICON_PLAY}</svg>
        </button>
      </div>
      <div class="album-title">${esc(t.title)}</div>
      <div class="album-sub">${fmtTime(t.duration)}${t.bpm ? ` · ${t.bpm} BPM` : ''}${t.keyscale ? ` · ${esc(t.keyscale)}` : ''}</div>
    `;
    card.onclick = () => {
      if (currentTrackId === t.id) togglePlayPause();
      else playFromList(tracks.map((x) => x.id), t.id);
    };
    recentGrid.appendChild(card);
  }
}

function renderCollectionView() {
  const list = getActiveCollectionTracks();
  const isPlaylist = currentView.startsWith('playlist:');
  const pl = isPlaylist ? playlists.find((p) => p.id === currentView.slice('playlist:'.length)) : null;

  if (currentView === 'liked') {
    collectionType.textContent = 'PLAYLIST';
    collectionTitle.textContent = 'Liked Songs';
    collectionArt.style.background = 'linear-gradient(135deg, #4f46e5 0%, #ec4899 55%, #fb923c 100%)';
    collectionHero.style.background = 'linear-gradient(135deg, rgba(236,72,153,0.45) 0%, rgba(79,70,229,0.38) 55%, rgba(16,16,22,0.88) 100%)';
    deletePlaylistBtn.hidden = true;
  } else if (pl) {
    collectionType.textContent = 'PLAYLIST';
    collectionTitle.textContent = pl.name;
    collectionArt.style.background = `linear-gradient(135deg, ${pl.color || '#00e5ff'} 0%, #5b21b6 100%)`;
    collectionHero.style.background = `linear-gradient(135deg, ${pl.color || '#00e5ff'}55 0%, rgba(124,58,237,0.32) 55%, rgba(16,16,22,0.88) 100%)`;
    deletePlaylistBtn.hidden = false;
  } else {
    collectionType.textContent = 'LOCAL LIBRARY';
    collectionTitle.textContent = 'All Songs';
    collectionArt.style.background = 'linear-gradient(135deg, #00e5ff 0%, #7c3aed 52%, #ff2a85 100%)';
    collectionHero.style.background = 'linear-gradient(135deg, rgba(124,58,237,0.42) 0%, rgba(255,42,133,0.3) 55%, rgba(16,16,22,0.88) 100%)';
    deletePlaylistBtn.hidden = true;
  }

  const totalDur = list.reduce((a, t) => a + (t.duration || 0), 0);
  collectionMeta.textContent = `${list.length} ${list.length === 1 ? 'song' : 'songs'} · ${fmtTime(totalDur)} · Saved locally in your browser`;

  trackList.innerHTML = '';
  if (!list.length) {
    trackTableHead.hidden = true;
    emptyLibrary.hidden = false;
    emptyTitle.textContent = searchQuery ? 'No matching tracks' : currentView === 'liked' ? 'No liked songs yet' : 'Your library is waiting';
    emptySub.textContent = searchQuery
      ? 'Try another search keyword.'
      : isPlaylist
        ? 'Click the + icon on any track in All Songs to add it to this playlist.'
        : 'Create your first song in the studio — every track saves locally in your browser with cover art & lyrics.';
    return;
  }
  trackTableHead.hidden = false;
  emptyLibrary.hidden = true;

  list.forEach((t, idx) => {
    const isCur = currentTrackId === t.id;
    const row = document.createElement('div');
    row.className = 'track-row' + (isCur ? ' playing' : '');
    const styleLine = [t.bpm ? `${t.bpm} BPM` : null, t.keyscale || null, t.caption].filter(Boolean).join(' · ');
    row.innerHTML = `
      <div class="track-num">${isCur && !audioEl.paused ? '♫' : idx + 1}</div>
      <div class="track-main">
        <div class="track-thumb textured" style="background:${coverStyle(t.cover)}"></div>
        <div class="track-titles">
          <div class="track-name">${esc(t.title)}</div>
          <div class="track-artist">AOM Local · ${esc(t.quality || 'balanced')}</div>
        </div>
      </div>
      <div class="track-style">${esc(styleLine)}</div>
      <div class="track-dur">${fmtTime(t.duration)}</div>
      <div class="track-btns">
        <button class="icon-btn heart-btn ${t.liked ? 'liked' : ''}" data-act="like" title="Like" type="button">
          <svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
        </button>
        <button class="icon-btn" data-act="pl" title="Add to playlist" type="button">
          <svg viewBox="0 0 24 24"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>
        </button>
        <button class="icon-btn" data-act="dl" title="Download WAV" type="button">
          <svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
        </button>
        <button class="icon-btn" data-act="del" title="${pl ? 'Remove from playlist' : 'Delete song'}" type="button">
          <svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
        </button>
      </div>
    `;

    row.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('button[data-act]');
      if (!btn) {
        if (currentTrackId === t.id) togglePlayPause();
        else playFromList(list.map((x) => x.id), t.id);
        return;
      }
      ev.stopPropagation();
      const act = btn.dataset.act;
      if (act === 'like') await toggleLike(t.id);
      else if (act === 'pl') openAddToPlaylistModal(t.id);
      else if (act === 'dl') await downloadTrackWav(t);
      else if (act === 'del') {
        if (pl) {
          pl.trackIds = pl.trackIds.filter((id) => id !== t.id);
          await savePlaylist(pl);
          renderPlaylistSidebar();
          renderCollectionView();
          toast(`Removed from "${pl.name}"`);
        } else {
          if (!confirm(`Delete "${t.title}" from your local library?`)) return;
          await deleteTrack(t.id);
          tracks = tracks.filter((x) => x.id !== t.id);
          playlists = await getAllPlaylists();
          if (currentTrackId === t.id) {
            audioEl.pause();
            currentTrackId = null;
            updatePlayerChrome();
          }
          updateCounts();
          renderPlaylistSidebar();
          renderCollectionView();
          renderRecentShelf();
          toast(`Deleted "${t.title}"`);
        }
      }
    });

    trackList.appendChild(row);
  });
}

async function toggleLike(trackId) {
  const t = tracks.find((x) => x.id === trackId);
  if (!t) return;
  t.liked = !t.liked;
  await updateTrack(t);
  updateCounts();
  updatePlayerChrome();
  if (currentView !== 'studio' && currentView !== 'queue') renderCollectionView();
}

async function downloadTrackWav(track) {
  const blob = await getTrackAudioBlob(track.id);
  if (!blob) {
    toast('Audio file missing from local storage');
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(track.title || 'aom-track').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.wav`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Player Engine
async function playFromList(ids, startTrackId, shuffle = false) {
  if (!ids.length) return;
  let order = [...ids];
  if (shuffle) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  }
  playQueue = order;
  playQueueIdx = startTrackId ? Math.max(0, order.indexOf(startTrackId)) : 0;
  await loadAndPlayTrack(playQueue[playQueueIdx]);
}

async function loadAndPlayTrack(trackId) {
  const track = tracks.find((t) => t.id === trackId);
  if (!track) return;
  const blob = await getTrackAudioBlob(trackId);
  if (!blob) {
    toast('Could not read audio from local storage');
    return;
  }
  if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
  currentObjectUrl = URL.createObjectURL(blob);
  currentTrackId = trackId;

  // Morph ambient Spotify color wash to this track's vibrant palette!
  if (track.cover) {
    setAmbientWash(track.cover.c1, track.cover.c3, track.cover.c2);
  }

  audioEl.src = currentObjectUrl;
  await audioEl.play().catch(() => {});
  updatePlayerChrome();
  updateMediaSession(track);
  renderRecentShelf();
  if (currentView !== 'studio' && currentView !== 'queue') renderCollectionView();
  if (!npOverlay.hidden) renderNowPlaying();
}

function togglePlayPause() {
  if (!currentTrackId) {
    if (tracks.length) playFromList(tracks.map((t) => t.id), tracks[0].id);
    return;
  }
  if (audioEl.paused) audioEl.play().catch(() => {});
  else audioEl.pause();
}

function playNext(auto = false) {
  if (!playQueue.length) return;
  if (repeatMode === 'one' && auto) {
    audioEl.currentTime = 0;
    audioEl.play().catch(() => {});
    return;
  }
  let nextIdx = playQueueIdx + 1;
  if (shuffleOn && playQueue.length > 1) {
    nextIdx = Math.floor(Math.random() * playQueue.length);
    if (nextIdx === playQueueIdx) nextIdx = (nextIdx + 1) % playQueue.length;
  } else if (nextIdx >= playQueue.length) {
    if (repeatMode === 'all' || !auto) nextIdx = 0;
    else return;
  }
  playQueueIdx = nextIdx;
  loadAndPlayTrack(playQueue[playQueueIdx]);
}

function playPrev() {
  if (!playQueue.length) return;
  if (audioEl.currentTime > 3) {
    audioEl.currentTime = 0;
    return;
  }
  playQueueIdx = (playQueueIdx - 1 + playQueue.length) % playQueue.length;
  loadAndPlayTrack(playQueue[playQueueIdx]);
}

function updatePlayerChrome() {
  const t = tracks.find((x) => x.id === currentTrackId);
  const playing = !!t && !audioEl.paused;
  playerBar.classList.toggle('is-playing', playing);
  playPauseIcon.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;

  if (!t) {
    playerTitle.textContent = 'Nothing playing';
    playerSub.textContent = 'AOM Local WebGPU Studio';
    playerCover.style.background = '';
    playerLikeBtn.hidden = true;
    playerDownloadBtn.hidden = true;

    sideCover.style.background = '';
    sideCoverEmpty.hidden = false;
    sideTitle.textContent = 'Nothing playing';
    sideSub.textContent = 'Pick or generate a song';
    sideLikeBtn.hidden = true;
    sideTags.innerHTML = '';
    sideLyrics.textContent = 'Select a song to view its lyrics & prompt.';
    return;
  }

  const subParts = [t.bpm ? `${t.bpm} BPM` : null, t.keyscale || null, fmtTime(t.duration)].filter(Boolean);
  playerTitle.textContent = t.title;
  playerSub.textContent = subParts.join(' · ') || 'AOM Local Studio';
  playerCover.style.background = coverStyle(t.cover);
  playerLikeBtn.hidden = false;
  playerLikeBtn.classList.toggle('liked', !!t.liked);
  playerDownloadBtn.hidden = false;
  playerDownloadBtn.href = currentObjectUrl || '#';
  playerDownloadBtn.download = `${(t.title || 'aom-track').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.wav`;

  // Update Spotify Right Sidebar
  sideCover.style.background = coverStyle(t.cover);
  sideCoverEmpty.hidden = true;
  sideTitle.textContent = t.title;
  sideSub.textContent = 'AOM · Local WebGPU';
  sideLikeBtn.hidden = false;
  sideLikeBtn.classList.toggle('liked', !!t.liked);
  sideTags.innerHTML = subParts.map((x) => `<span class="side-tag">${esc(x)}</span>`).join('');
  sideLyrics.textContent = t.lyrics?.trim() ? t.lyrics : (t.caption || '[Instrumental Track]');
}

function updateMediaSession(t) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: 'AOM · ACE Open Music',
    album: 'Local WebGPU Library',
    artwork: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  });
  navigator.mediaSession.setActionHandler('play', () => audioEl.play().catch(() => {}));
  navigator.mediaSession.setActionHandler('pause', () => audioEl.pause());
  navigator.mediaSession.setActionHandler('previoustrack', () => playPrev());
  navigator.mediaSession.setActionHandler('nexttrack', () => playNext(false));
}

// Now Playing Fullscreen Visualizer
function ensureAnalyser() {
  if (analyser) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
    const src = audioCtx.createMediaElementSource(audioEl);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 128;
    src.connect(analyser);
    analyser.connect(audioCtx.destination);
  } catch {}
}

function drawNpVisualizer() {
  if (npOverlay.hidden) {
    visRaf = null;
    return;
  }
  const ctx = npVisCanvas.getContext('2d');
  const w = npVisCanvas.width;
  const h = npVisCanvas.height;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const bins = 48;
  let data = null;
  if (analyser && !audioEl.paused) {
    data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
  }
  const t = performance.now() / 1000;
  const baseR = 92;

  for (let i = 0; i < bins; i++) {
    const angle = (i / bins) * Math.PI * 2 - Math.PI / 2;
    const raw = data ? data[i % data.length] / 255 : (Math.sin(t * 2.2 + i * 0.4) * 0.5 + 0.5) * 0.2;
    const len = 14 + raw * 82;
    ctx.strokeStyle = `rgba(255, 255, 255, ${(0.35 + raw * 0.65).toFixed(2)})`;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * baseR, cy + Math.sin(angle) * baseR);
    ctx.lineTo(cx + Math.cos(angle) * (baseR + len), cy + Math.sin(angle) * (baseR + len));
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(10, 7, 22, 0.55)';
  ctx.beginPath();
  ctx.arc(cx, cy, 42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, Math.PI * 2);
  ctx.fill();
  visRaf = requestAnimationFrame(drawNpVisualizer);
}

function renderNowPlaying() {
  const t = tracks.find((x) => x.id === currentTrackId);
  if (!t) return;
  npCover.style.background = coverStyle(t.cover);
  npBackdrop.style.background = `radial-gradient(circle at 28% 22%, ${t.cover?.c1 || '#ff2a85'}66, transparent 58%), radial-gradient(circle at 78% 82%, ${t.cover?.c3 || '#7c3aed'}66, transparent 60%), #09080f`;
  npTitle.textContent = t.title;
  const tags = [t.bpm ? `${t.bpm} BPM` : null, t.keyscale || null, fmtTime(t.duration), t.quality ? `${t.quality}` : null].filter(Boolean);
  npTags.innerHTML = tags.map((x) => `<span class="np-tag">${esc(x)}</span>`).join('');
  npPrompt.textContent = t.caption || '';
  npLyrics.textContent = t.lyrics?.trim() ? t.lyrics : '[Instrumental Track]';
}

function openNowPlaying() {
  if (!currentTrackId) return;
  ensureAnalyser();
  if (audioCtx?.state === 'suspended') audioCtx.resume().catch(() => {});
  renderNowPlaying();
  npOverlay.hidden = false;
  if (!visRaf) drawNpVisualizer();
}

// Modals
function openModal(title, node) {
  modalTitle.textContent = title;
  modalBody.innerHTML = '';
  modalBody.appendChild(node);
  modalBackdrop.hidden = false;
}

function closeModal() {
  modalBackdrop.hidden = true;
}

function openCreatePlaylistModal(onCreated = null) {
  const wrap = document.createElement('div');
  const colors = ['#ff2a85', '#00e5ff', '#ffc42e', '#7c3aed', '#1ed760', '#ff6238'];
  const pick = colors[playlists.length % colors.length];
  wrap.innerHTML = `
    <label class="field">
      <span class="field-lbl">Playlist Name</span>
      <input id="newPlInput" type="text" placeholder="e.g. Late Night Synthwave">
    </label>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
      <button class="btn-outline" id="plCancelBtn" type="button">Cancel</button>
      <button class="btn-primary-glow sm" id="plSaveBtn" type="button">Create</button>
    </div>
  `;
  openModal('New Playlist', wrap);
  const inp = wrap.querySelector('#newPlInput');
  inp.focus();
  wrap.querySelector('#plCancelBtn').onclick = closeModal;
  const doCreate = async () => {
    const name = inp.value.trim();
    if (!name) return;
    const pl = { id: uid(), name, color: pick, trackIds: [], createdAt: Date.now() };
    await savePlaylist(pl);
    playlists.push(pl);
    renderPlaylistSidebar();
    closeModal();
    if (onCreated) onCreated(pl);
    else setView(`playlist:${pl.id}`);
  };
  wrap.querySelector('#plSaveBtn').onclick = doCreate;
  inp.onkeydown = (e) => { if (e.key === 'Enter') doCreate(); };
}

function openAddToPlaylistModal(trackId) {
  const wrap = document.createElement('div');
  const list = document.createElement('div');
  list.className = 'modal-pl-list';
  for (const pl of playlists) {
    const has = pl.trackIds.includes(trackId);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'modal-pl-item';
    btn.innerHTML = `<span>${esc(pl.name)}</span><span style="color:${has ? 'var(--lime)' : 'var(--cyan)'}">${has ? '✓ Added' : '+ Add'}</span>`;
    btn.onclick = async () => {
      if (has) pl.trackIds = pl.trackIds.filter((id) => id !== trackId);
      else pl.trackIds.push(trackId);
      await savePlaylist(pl);
      renderPlaylistSidebar();
      closeModal();
      toast(has ? `Removed from "${pl.name}"` : `Added to "${pl.name}"`);
    };
    list.appendChild(btn);
  }
  wrap.appendChild(list);

  const newBtn = document.createElement('button');
  newBtn.type = 'button';
  newBtn.className = 'btn-primary-glow sm';
  newBtn.style.width = '100%';
  newBtn.textContent = '+ Create New Playlist';
  newBtn.onclick = () => {
    openCreatePlaylistModal(async (pl) => {
      pl.trackIds.push(trackId);
      await savePlaylist(pl);
      renderPlaylistSidebar();
      toast(`Added to "${pl.name}"`);
    });
  };
  wrap.appendChild(newBtn);
  openModal('Add to Playlist', wrap);
}

// Async Render Queue
function renderQueueView() {
  updateCounts();
  const activeJobs = renderQueue.filter((j) => j.status === 'running' || j.status === 'queued');
  const running = renderQueue.find((j) => j.status === 'running');
  if (running) {
    liveJobPill.hidden = false;
    liveJobText.textContent = `${running.title} · ${running.pillLabel || 'Rendering…'}`;
  } else {
    liveJobPill.hidden = true;
  }

  // Right sidebar mini live queue
  if (activeJobs.length) {
    sideQueueWrap.hidden = false;
    sideQueueMini.innerHTML = '';
    for (const j of activeJobs.slice(0, 4)) {
      const row = document.createElement('div');
      row.className = 'side-q-row';
      row.innerHTML = `
        <span class="side-q-title">${esc(j.title)}</span>
        <span class="side-q-pill">${esc(j.pillLabel)}</span>
        <button class="side-q-x" type="button" title="${j.status === 'running' ? 'Cancel render' : 'Remove from queue'}" aria-label="Cancel or remove">✕</button>
      `;
      row.querySelector('.side-q-x').addEventListener('click', () => {
        if (j.status === 'running') cancelJob(j.id);
        else removeJob(j.id);
      });
      sideQueueMini.appendChild(row);
    }
  } else {
    sideQueueWrap.hidden = true;
  }

  const hasClearable = renderQueue.some((j) => j.status === 'done' || j.status === 'error' || j.status === 'cancelled');
  clearQueueBtn.hidden = !hasClearable;

  queueList.innerHTML = '';
  if (!renderQueue.length) {
    emptyQueue.hidden = false;
    return;
  }
  emptyQueue.hidden = true;

  for (const job of renderQueue) {
    const card = document.createElement('div');
    card.className = `job-card ${job.status}`;
    const actionsHtml =
      job.status === 'done' && job.trackId
        ? `<button class="btn-primary-glow sm" data-jact="play" type="button">Play</button>
           <button class="icon-btn" data-jact="remove" type="button" title="Remove from queue" aria-label="Remove">✕</button>`
        : job.status === 'running'
          ? `<button class="btn-danger-outline sm" data-jact="cancel" type="button">Cancel</button>`
          : job.status === 'queued'
            ? `<button class="btn-outline sm" data-jact="remove" type="button">Remove</button>`
            : `<button class="btn-outline sm" data-jact="retry" type="button">Retry</button>
               <button class="icon-btn" data-jact="remove" type="button" title="Remove from queue" aria-label="Remove">✕</button>`;

    card.innerHTML = `
      <div class="job-top">
        <div class="job-art textured" style="background:${coverStyle(job.cover)}"></div>
        <div class="job-info">
          <div class="job-title">${esc(job.title)} <span class="dim" style="font-size:12px">· ${job.duration}s · ${esc(job.quality)}</span></div>
          <div class="job-status">${esc(job.statusText)}</div>
        </div>
        <div class="job-actions">${actionsHtml}</div>
      </div>
      <div class="job-stages">
        <div class="job-st ${job.stLm}">
          <div class="job-st-name"><span>1. Music LM</span><span>${Math.round(job.pLm)}%</span></div>
          <div class="thin-bar"><div class="thin-fill" style="width:${job.pLm}%"></div></div>
        </div>
        <div class="job-st ${job.stDit}">
          <div class="job-st-name"><span>2. Flow DiT</span><span>${Math.round(job.pDit)}%</span></div>
          <div class="thin-bar"><div class="thin-fill" style="width:${job.pDit}%"></div></div>
        </div>
        <div class="job-st ${job.stDec}">
          <div class="job-st-name"><span>3. Decoder</span><span>${Math.round(job.pDec)}%</span></div>
          <div class="thin-bar"><div class="thin-fill" style="width:${job.pDec}%"></div></div>
        </div>
      </div>
    `;
    card.querySelector('[data-jact="play"]')?.addEventListener('click', () => {
      playFromList(tracks.map((t) => t.id), job.trackId);
    });
    card.querySelector('[data-jact="cancel"]')?.addEventListener('click', () => cancelJob(job.id));
    card.querySelector('[data-jact="remove"]')?.addEventListener('click', () => removeJob(job.id));
    card.querySelector('[data-jact="retry"]')?.addEventListener('click', () => retryJob(job.id));
    queueList.appendChild(card);
  }
}

function cancelJob(jobId) {
  const job = renderQueue.find((j) => j.id === jobId);
  if (!job) return;
  if (job.status === 'queued') {
    job.status = 'cancelled';
    job.statusText = 'Cancelled';
    renderQueueView();
    return;
  }
  if (job.status === 'running') {
    job.cancelled = true;
    job.statusText = 'Cancelling…';
    renderQueueView();
    if (activeAbort) activeAbort.abort();
    if (activeWorker) {
      try { activeWorker.postMessage({ type: 'cancel' }); } catch {}
      const w = activeWorker;
      const rej = activeWorkerReject;
      activeWorker = null;
      activeWorkerReject = null;
      setTimeout(() => {
        try { w.terminate(); } catch {}
        if (rej) rej(new Error('Cancelled'));
      }, 150);
    }
  }
}

function removeJob(jobId) {
  const idx = renderQueue.findIndex((j) => j.id === jobId);
  if (idx < 0) return;
  const job = renderQueue[idx];
  if (job.status === 'running') {
    cancelJob(jobId);
  }
  renderQueue.splice(idx, 1);
  renderQueueView();
}

function retryJob(jobId) {
  const job = renderQueue.find((j) => j.id === jobId);
  if (!job) return;
  job.status = 'queued';
  job.statusText = 'Queued — waiting for GPU worker…';
  job.pillLabel = 'Queued';
  job.stLm = '';
  job.stDit = '';
  job.stDec = '';
  job.pLm = 0;
  job.pDit = 0;
  job.pDec = 0;
  job.cancelled = false;
  job.trackId = null;
  renderQueueView();
  processQueue();
}

function clearFinishedJobs() {
  for (let i = renderQueue.length - 1; i >= 0; i--) {
    const s = renderQueue[i].status;
    if (s === 'done' || s === 'error' || s === 'cancelled') {
      renderQueue.splice(i, 1);
    }
  }
  renderQueueView();
}

function runWorker(url, payload, onMessage) {
  return new Promise((resolve, reject) => {
    const w = new Worker(url, { type: 'module' });
    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      if (activeWorker === w) {
        activeWorker = null;
        activeWorkerReject = null;
      }
      try { w.terminate(); } catch {}
      fn(val);
    };
    activeWorker = w;
    activeWorkerReject = (err) => finish(reject, err);
    w.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'done') {
        finish(resolve, m);
      } else if (m.type === 'error') {
        finish(reject, new Error(m.error));
      } else {
        onMessage(m);
      }
    };
    w.onerror = (err) => {
      finish(reject, new Error(err.message || 'Worker error'));
    };
    w.postMessage({ type: 'run', ...payload });
  });
}

function enqueueSong() {
  if (!webgpuReady) {
    toast('WebGPU + WASM JSPI is required (Chrome / Edge / Safari 26+)');
    return;
  }
  const caption = captionInput.value.trim();
  if (!caption) {
    toast('Enter a sound prompt or pick a vibe card!');
    return;
  }
  const rawSeed = parseInt(seedInput.value, 10);
  const seed = Number.isFinite(rawSeed) && rawSeed >= 0 ? rawSeed : Math.floor(Math.random() * 2 ** 31);
  const title =
    titleInput.value.trim() ||
    caption.split(/[,:]/)[0].trim().slice(0, 32) ||
    `Track #${tracks.length + renderQueue.length + 1}`;
  const duration = Number(durSlider.value);
  const quality = qualitySelect.value;
  const steps = quality === 'fast' ? 8 : quality === 'studio' ? 15 : 12;
  const loopDepth = quality === 'fast' ? 1 : 2;
  const lyrics = lyricsInput.value.trim();

  const job = {
    id: uid(),
    title,
    caption,
    lyrics,
    duration,
    quality,
    steps,
    loopDepth,
    seed,
    cover: makeCoverSpec(seed, title),
    status: 'queued',
    statusText: 'Queued — waiting for GPU worker…',
    pillLabel: 'Queued',
    stLm: '',
    stDit: '',
    stDec: '',
    pLm: 0,
    pDit: 0,
    pDec: 0,
    cancelled: false,
    trackId: null,
  };

  renderQueue.unshift(job);
  renderQueueView();
  toast(`Queued "${title}" — rendering in background`, 'View Queue', () => setView('queue'));
  processQueue();
}

async function processQueue() {
  if (isProcessingQueue) return;
  isProcessingQueue = true;

  if (navigator.wakeLock?.request) {
    navigator.wakeLock.request('screen').then((l) => (wakeLock = l)).catch(() => {});
  }

  try {
    while (true) {
      const job = [...renderQueue].reverse().find((j) => j.status === 'queued');
      if (!job) break;

      job.status = 'running';
      job.statusText = 'Checking local OPFS model cache…';
      job.pillLabel = 'Preparing…';
      renderQueueView();

      const t0 = performance.now();
      try {
        await ensureModelsWithUI();
        if (job.cancelled) throw new Error('Cancelled');

        job.stLm = 'active';
        job.statusText = 'Loading Music LM onto WebGPU…';
        job.pillLabel = 'LM Loading';
        renderQueueView();
        let lmMusicT0 = 0;

        const prof = getProfile(activeProfileId);
        const lmSpec = prof.files.find((f) => f.key === 'lm');
        const ditSpec = prof.files.find((f) => f.key === 'dit');

        const lmOut = await runWorker(
          './workers/lm-worker.js',
          {
            caption: job.caption,
            lyrics: job.lyrics,
            duration: job.duration,
            seed: job.seed,
            loopDepth: job.loopDepth,
            lmFile: lmSpec.name,
            mobileMode: activeProfileId === 'mobile' || isMobileGpu,
          },
          (m) => {
            if (m.type === 'log') log(m.text);
            else if (m.type === 'status') {
              job.statusText = m.message;
              if (m.phase === 'lm_music') lmMusicT0 = performance.now();
              job.pillLabel = m.phase === 'lm_plan' ? 'Planning…' : 'Composing…';
              renderQueueView();
            } else if (m.type === 'load_progress') {
              job.pLm = Math.round(m.progress * 18);
              job.statusText = `Uploading Music LM (${Math.round(m.progress * 100)}%)…`;
              renderQueueView();
            } else if (m.type === 'plan_ready') {
              job.planMeta = m.meta;
              job.pLm = 24;
              renderQueueView();
            } else if (m.type === 'token_progress' && m.isMusic) {
              const frac = Math.min(1, m.count / Math.max(1, m.limit));
              const dt = Math.max(0.1, (performance.now() - lmMusicT0) / 1000);
              const tps = (m.count / dt).toFixed(1);
              job.pLm = 24 + frac * 76;
              job.statusText = `Composing tokens: ${m.count}/${m.limit} (${tps} tok/s)`;
              job.pillLabel = `LM ${Math.round(frac * 100)}%`;
              renderQueueView();
            }
          }
        );

        if (job.cancelled) throw new Error('Cancelled');
        job.stLm = 'done';
        job.pLm = 100;
        job.stDit = 'active';
        job.statusText = 'Loading Flash DiT onto WebGPU…';
        job.pillLabel = 'DiT Loading';
        renderQueueView();

        const audioOut = await runWorker(
          './workers/audio-worker.js',
          {
            musicTokens: lmOut.musicTokens,
            promptIds: lmOut.promptIds,
            lyricIds: lmOut.lyricIds,
            seed: job.seed,
            steps: job.steps,
            ditFile: ditSpec.name,
            mobileMode: activeProfileId === 'mobile' || isMobileGpu,
          },
          (m) => {
            if (m.type === 'log') log(m.text);
            else if (m.type === 'status') {
              job.statusText = m.message;
              if (m.phase.startsWith('dec')) {
                job.stDit = 'done';
                job.pDit = 100;
                job.stDec = 'active';
                job.pillLabel = 'Decoding 48 kHz…';
              }
              renderQueueView();
            } else if (m.type === 'load_progress') {
              if (job.stDec === 'active') {
                job.pDec = Math.round(m.progress * 50);
                job.statusText = `Uploading Decoder (${Math.round(m.progress * 100)}%)…`;
              } else {
                job.pDit = Math.round(m.progress * 18);
                job.statusText = `Uploading Flash DiT (${Math.round(m.progress * 100)}%)…`;
              }
              renderQueueView();
            } else if (m.type === 'dit_step') {
              const done = (m.window - 1) * m.totalSteps + m.step;
              const all = m.totalWindows * m.totalSteps;
              job.pDit = 18 + (done / Math.max(1, all)) * 82;
              job.statusText = `DiT Window ${m.window}/${m.totalWindows} · Step ${m.step}/${m.totalSteps}`;
              job.pillLabel = `DiT ${m.step}/${m.totalSteps}`;
              renderQueueView();
            } else if (m.type === 'dec_progress') {
              const frac = Math.min(1, m.done / Math.max(1, m.total));
              job.pDec = Math.round(15 + frac * 85);
              job.statusText = `Decoding 48 kHz audio (${Math.round(frac * 100)}%)…`;
              job.pillLabel = `Decode ${Math.round(frac * 100)}%`;
              renderQueueView();
            }
          }
        );

        job.stDit = 'done';
        job.pDit = 100;
        job.stDec = 'done';
        job.pDec = 100;

        const wavBlob = encodeWav(audioOut.pcm, audioOut.sampleRate, audioOut.channels);
        const songDur = audioOut.pcm.length / 2 / audioOut.sampleRate;
        const totalSec = (performance.now() - t0) / 1000;

        const trackMeta = {
          id: uid(),
          title: job.title,
          caption: lmOut.meta?.caption || job.caption,
          lyrics: job.lyrics,
          bpm: lmOut.meta?.bpm || null,
          keyscale: lmOut.meta?.keyscale || null,
          duration: songDur,
          quality: job.quality,
          seed: job.seed,
          cover: job.cover,
          liked: false,
          size: wavBlob.size,
          renderSeconds: totalSec,
          createdAt: Date.now(),
        };

        await saveTrack(trackMeta, wavBlob);
        tracks.unshift(trackMeta);

        job.status = 'done';
        job.trackId = trackMeta.id;
        job.statusText = `Saved to Library (${songDur.toFixed(1)}s WAV · rendered in ${totalSec.toFixed(1)}s)`;
        log(`[Done] "${trackMeta.title}" saved locally (${fmtBytes(wavBlob.size)}, ${totalSec.toFixed(1)}s).`);

        updateCounts();
        renderRecentShelf();
        if (currentView !== 'studio' && currentView !== 'queue') renderCollectionView();
        renderQueueView();

        toast(`"${trackMeta.title}" is ready!`, 'Play Now', () => {
          playFromList(tracks.map((t) => t.id), trackMeta.id);
        });
      } catch (err) {
        if (job.cancelled || err.message === 'Cancelled' || err.name === 'AbortError') {
          job.status = 'cancelled';
          job.statusText = 'Cancelled';
        } else {
          job.status = 'error';
          job.statusText = `Error: ${err.message}`;
          log(`[ERROR] ${job.title}: ${err.message}`);
          toast(`Render failed for "${job.title}": ${err.message}`);
        }
        renderQueueView();
      }
    }
  } finally {
    isProcessingQueue = false;
    renderQueueView();
    if (wakeLock) {
      wakeLock.release().catch(() => {});
      wakeLock = null;
    }
  }
}

// Wire UI
document.querySelectorAll('.rail-btn, .lib-row[data-view], .mob-tab').forEach((btn) => {
  btn.addEventListener('click', () => setView(btn.dataset.view));
});

PRESETS.forEach((p, idx) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'vibe-card textured';
  b.style.background = p.bg;
  b.innerHTML = `<span class="vibe-name">${esc(p.label)}</span><span class="vibe-bpm">${esc(p.bpmHint)}</span>`;
  b.onclick = () => {
    titleInput.value = p.title;
    captionInput.value = p.caption;
    lyricsInput.value = p.lyrics;
  };
  presetBar.appendChild(b);
  if (idx === 0) {
    titleInput.value = p.title;
    captionInput.value = p.caption;
    lyricsInput.value = p.lyrics;
  }
});

durSlider.addEventListener('input', () => { durVal.textContent = `${durSlider.value} s`; });
qualitySelect.addEventListener('change', () => {
  const map = { fast: 'Fast', balanced: 'Balanced', studio: 'Studio' };
  qualVal.textContent = map[qualitySelect.value] || 'Balanced';
});
clearLyricsBtn.addEventListener('click', () => { lyricsInput.value = ''; });

// On-demand Local Lyric Writer (Qwen 3.5 0.8B · Q4_K_M on WebGPU via ace_lm.wasm)
let lyricBusy = false;
let lyricAbort = null;
let lyricWorker = null;

function stopLyricWriter() {
  if (lyricAbort) { lyricAbort.abort(); lyricAbort = null; }
  if (lyricWorker) {
    try { lyricWorker.postMessage({ type: 'cancel' }); } catch {}
    const w = lyricWorker;
    lyricWorker = null;
    setTimeout(() => { try { w.terminate(); } catch {} }, 120);
  }
  lyricBusy = false;
  autoLyricsBtn.classList.remove('busy');
  autoLyricsBtn.textContent = '✦ Write Lyrics';
  lyricAiBar.hidden = true;
}

async function generateLocalLyrics() {
  if (lyricBusy) {
    stopLyricWriter();
    toast('Lyric generation cancelled');
    return;
  }
  if (!webgpuReady) {
    toast('WebGPU + WASM JSPI is required to run Qwen 3.5 0.8B locally');
    return;
  }
  if (isProcessingQueue) {
    toast('Wait for the active song render to finish before writing lyrics on GPU');
    return;
  }
  const caption = captionInput.value.trim();
  const title = titleInput.value.trim();
  const existing = lyricsInput.value.trim();
  // If user typed a short plain-text idea (without [Verse] tags), treat it as the song topic!
  const topic = existing && !existing.includes('[') && existing.length <= 280 ? existing : '';

  if (!caption && !title && !topic) {
    toast('Add a Sound Prompt, Title, or short topic first!');
    return;
  }

  lyricBusy = true;
  autoLyricsBtn.classList.add('busy');
  autoLyricsBtn.textContent = '✕ Cancel';
  lyricAiBar.hidden = false;
  lyricAiFill.style.width = '0%';
  lyricAiPct.textContent = '';

  try {
    const info = await inspectLyricModel();
    if (!info.cached) {
      lyricAiText.textContent = 'Downloading Qwen 3.5 0.8B (508 MB, one-time)…';
      lyricAbort = new AbortController();
      await ensureLyricModel((p) => {
        const pct = Math.min(100, (p.totalDone / p.totalSize) * 100);
        lyricAiFill.style.width = `${pct.toFixed(1)}%`;
        lyricAiPct.textContent = `${pct.toFixed(0)}% · ${fmtBytes(p.speedBps || 0)}/s`;
        lyricAiText.textContent = `Downloading Qwen 3.5 0.8B (${fmtBytes(p.totalDone)} / ${fmtBytes(p.totalSize)})`;
      }, lyricAbort.signal);
      lyricAbort = null;
    }

    if (!lyricBusy) return;
    lyricAiText.textContent = 'Loading Qwen 3.5 0.8B onto WebGPU…';
    lyricAiFill.style.width = '12%';
    lyricAiPct.textContent = '';

    const lyrics = await new Promise((resolve, reject) => {
      const w = new Worker('./workers/lyric-worker.js', { type: 'module' });
      lyricWorker = w;
      w.onmessage = (ev) => {
        const m = ev.data;
        if (m.type === 'log') {
          log(m.text);
        } else if (m.type === 'status') {
          lyricAiText.textContent = m.message;
        } else if (m.type === 'load_progress') {
          const pct = Math.round(m.progress * 30);
          lyricAiFill.style.width = `${pct}%`;
          lyricAiPct.textContent = `${Math.round(m.progress * 100)}%`;
        } else if (m.type === 'token_progress') {
          const frac = Math.min(1, m.count / Math.max(1, m.limit));
          lyricAiFill.style.width = `${Math.round(30 + frac * 70)}%`;
          lyricAiPct.textContent = `${m.count} tok`;
          lyricAiText.textContent = 'Writing lyrics locally with Qwen 3.5 0.8B…';
        } else if (m.type === 'done') {
          lyricWorker = null;
          w.terminate();
          resolve(m.lyrics);
        } else if (m.type === 'error') {
          lyricWorker = null;
          w.terminate();
          reject(new Error(m.error));
        }
      };
      w.onerror = (err) => {
        lyricWorker = null;
        w.terminate();
        reject(new Error(err.message || 'Lyric worker failed'));
      };
      w.postMessage({
        type: 'write',
        title,
        caption,
        topic,
        duration: Number(durSlider.value),
        seed: Math.floor(Math.random() * 2 ** 31),
      });
    });

    if (!lyricBusy) return;
    lyricsInput.value = lyrics;
    log(`[Lyrics] Qwen 3.5 0.8B generated ${lyrics.split('\n').length} lines locally.`);
    toast('Lyrics written locally with Qwen 3.5 0.8B!');
  } catch (err) {
    if (err.name !== 'AbortError' && err.message !== 'Cancelled') {
      log(`[Lyrics ERROR] ${err.message}`);
      toast(`Lyric error: ${err.message}`);
    }
  } finally {
    lyricBusy = false;
    lyricAbort = null;
    if (lyricWorker) {
      try { lyricWorker.terminate(); } catch {}
      lyricWorker = null;
    }
    autoLyricsBtn.classList.remove('busy');
    autoLyricsBtn.textContent = '✦ Write Lyrics';
    lyricAiBar.hidden = true;
  }
}

autoLyricsBtn.addEventListener('click', generateLocalLyrics);
queueSongBtn.addEventListener('click', enqueueSong);
seeAllBtn.addEventListener('click', () => setView('library'));
emptyCreateBtn.addEventListener('click', () => setView('studio'));
liveJobPill.addEventListener('click', () => setView('queue'));
openModelsBtn.addEventListener('click', () => setView('queue'));
newPlaylistBtn.addEventListener('click', () => openCreatePlaylistModal());

quickDownloadBtn.addEventListener('click', () => {
  setView('queue');
  ensureModelsWithUI().catch(() => {});
});
modelProfileSelect.addEventListener('change', async () => {
  activeProfileId = modelProfileSelect.value;
  savePrefs({ modelProfile: activeProfileId });
  await refreshCacheUI();
  toast(`Switched to ${getProfile(activeProfileId).shortLabel} weights`);
});

dlModelsQueueBtn.addEventListener('click', () => ensureModelsWithUI().catch(() => {}));
clearQueueBtn.addEventListener('click', clearFinishedJobs);
cancelDlBtn.addEventListener('click', () => { if (activeAbort) activeAbort.abort(); });

clearCacheBtn.addEventListener('click', async () => {
  if (!confirm('Remove the 3.66 GB cached AI models from this browser? Your saved songs stay untouched.')) return;
  await clearCache();
  await refreshCacheUI();
  toast('Cleared model cache (saved songs untouched)');
});

searchInput.addEventListener('input', () => {
  searchQuery = searchInput.value;
  if (currentView === 'studio' || currentView === 'queue') {
    if (searchQuery.trim()) setView('library');
  } else {
    renderCollectionView();
  }
});

playCollectionBtn.addEventListener('click', () => {
  const list = getActiveCollectionTracks();
  if (list.length) playFromList(list.map((t) => t.id), list[0].id, false);
});
shuffleCollectionBtn.addEventListener('click', () => {
  const list = getActiveCollectionTracks();
  if (list.length) playFromList(list.map((t) => t.id), null, true);
});
deletePlaylistBtn.addEventListener('click', async () => {
  if (!currentView.startsWith('playlist:')) return;
  const plId = currentView.slice('playlist:'.length);
  const pl = playlists.find((p) => p.id === plId);
  if (!pl || !confirm(`Delete playlist "${pl.name}"?`)) return;
  await deletePlaylist(plId);
  playlists = playlists.filter((p) => p.id !== plId);
  renderPlaylistSidebar();
  setView('library');
  toast(`Deleted "${pl.name}"`);
});

// Player
playPauseBtn.addEventListener('click', togglePlayPause);
nextBtn.addEventListener('click', () => playNext(false));
prevBtn.addEventListener('click', playPrev);
playerLikeBtn.addEventListener('click', (e) => { e.stopPropagation(); if (currentTrackId) toggleLike(currentTrackId); });
sideLikeBtn.addEventListener('click', () => { if (currentTrackId) toggleLike(currentTrackId); });

shuffleBtn.addEventListener('click', () => {
  shuffleOn = !shuffleOn;
  shuffleBtn.classList.toggle('active', shuffleOn);
  savePrefs({ shuffleOn });
});

repeatBtn.addEventListener('click', () => {
  repeatMode = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
  repeatBtn.classList.toggle('active', repeatMode !== 'off');
  repeatBtn.title = repeatMode === 'one' ? 'Repeat One' : repeatMode === 'all' ? 'Repeat All' : 'Repeat Off';
  savePrefs({ repeatMode });
  toast(repeatBtn.title);
});

volSlider.addEventListener('input', () => {
  audioEl.volume = Number(volSlider.value);
  savePrefs({ volume: audioEl.volume });
});

let scrubbing = false;
function seekFromClientX(clientX) {
  const rect = seekBar.getBoundingClientRect();
  const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
    audioEl.currentTime = frac * audioEl.duration;
  }
  seekFill.style.width = `${frac * 100}%`;
  seekThumb.style.left = `${frac * 100}%`;
}
seekBar.addEventListener('pointerdown', (e) => { scrubbing = true; seekBar.setPointerCapture(e.pointerId); seekFromClientX(e.clientX); });
seekBar.addEventListener('pointermove', (e) => { if (scrubbing) seekFromClientX(e.clientX); });
seekBar.addEventListener('pointerup', () => { scrubbing = false; });

audioEl.addEventListener('play', () => {
  updatePlayerChrome();
  renderRecentShelf();
  if (currentView !== 'studio' && currentView !== 'queue') renderCollectionView();
});
audioEl.addEventListener('pause', () => {
  updatePlayerChrome();
  renderRecentShelf();
  if (currentView !== 'studio' && currentView !== 'queue') renderCollectionView();
});
audioEl.addEventListener('ended', () => playNext(true));
audioEl.addEventListener('timeupdate', () => {
  if (scrubbing) return;
  const cur = audioEl.currentTime || 0;
  const dur = Number.isFinite(audioEl.duration) ? audioEl.duration : 0;
  timeNow.textContent = fmtTime(cur);
  timeTotal.textContent = fmtTime(dur);
  const pct = dur > 0 ? (cur / dur) * 100 : 0;
  seekFill.style.width = `${pct}%`;
  seekThumb.style.left = `${pct}%`;
});

playerNowTrigger.addEventListener('click', (e) => { if (!e.target.closest('button')) openNowPlaying(); });
lyricsDrawerBtn.addEventListener('click', openNowPlaying);
expandNpBtn.addEventListener('click', openNowPlaying);
closeNpBtn.addEventListener('click', () => { npOverlay.hidden = true; });
closeModalBtn.addEventListener('click', closeModal);
modalBackdrop.addEventListener('click', (e) => { if (e.target === modalBackdrop) closeModal(); });

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') { e.preventDefault(); togglePlayPause(); }
  else if (e.code === 'Escape') { npOverlay.hidden = true; closeModal(); }
});

// PWA Service Worker & Install Flow
let deferredInstallPrompt = null;

function isStandaloneMode() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIosSafari() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
}

function initPWA() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js', { scope: './' })
        .then((reg) => {
          reg.addEventListener('updatefound', () => {
            const nw = reg.installing;
            if (!nw) return;
            nw.addEventListener('statechange', () => {
              if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                toast('AOM updated — reload to use latest version');
              }
            });
          });
        })
        .catch(() => {});
    });
  }

  if (isStandaloneMode()) {
    installAppBtn.hidden = true;
    return;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    installAppBtn.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    installAppBtn.hidden = true;
    toast('AOM installed!');
  });

  if (isIosSafari()) {
    installAppBtn.hidden = false;
  }

  installAppBtn.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice.catch(() => null);
      deferredInstallPrompt = null;
      if (choice?.outcome === 'accepted') {
        installAppBtn.hidden = true;
      }
      return;
    }
    if (isIosSafari()) {
      const box = document.createElement('div');
      box.style.cssText = 'display:grid;gap:12px;font-size:13.5px;line-height:1.5;color:rgba(255,255,255,0.85)';
      box.innerHTML = `
        <p style="margin:0">Install <strong>AOM</strong> on your Home Screen for full-screen standalone playback and offline access:</p>
        <ol style="margin:0;padding-left:20px;display:grid;gap:6px">
          <li>Tap the <strong>Share</strong> icon in Safari's toolbar.</li>
          <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
          <li>Tap <strong>Add</strong> in the top right.</li>
        </ol>
      `;
      openModal('Install AOM App', box);
    }
  });
}

async function boot() {
  initPWA();

  const prefs = loadPrefs();
  if (prefs.modelProfile && (prefs.modelProfile === 'mobile' || prefs.modelProfile === 'desktop')) {
    activeProfileId = prefs.modelProfile;
  }
  modelProfileSelect.value = activeProfileId;
  if (typeof prefs.volume === 'number') {
    audioEl.volume = prefs.volume;
    volSlider.value = String(prefs.volume);
  } else {
    audioEl.volume = 0.9;
  }
  shuffleOn = !!prefs.shuffleOn;
  shuffleBtn.classList.toggle('active', shuffleOn);
  repeatMode = prefs.repeatMode || 'off';
  repeatBtn.classList.toggle('active', repeatMode !== 'off');

  [tracks, playlists] = await Promise.all([getAllTracks(), getAllPlaylists()]);
  updateCounts();
  renderPlaylistSidebar();
  renderRecentShelf();
  updatePlayerChrome();
  detectHardware();
  refreshCacheUI();

  // Handle PWA shortcut deep-links (e.g. /?view=library or /?view=queue)
  const startView = new URLSearchParams(location.search).get('view');
  if (startView && ['studio', 'library', 'queue', 'liked'].includes(startView)) {
    setView(startView);
  }
}

boot();
