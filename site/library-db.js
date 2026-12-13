// library-db.js: Persistent local song library (IndexedDB for audio blobs + metadata + playlists, localStorage for prefs)

const DB_NAME = 'ace-music-studio-v1';
const DB_VERSION = 1;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('tracks')) {
        const s = db.createObjectStore('tracks', { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('audio')) {
        db.createObjectStore('audio', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('playlists')) {
        db.createObjectStore('playlists', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Vibrant procedural cover palette per track (deterministic from seed + title)
const PALETTES = [
  ['#ff2e63', '#ff9a3c', '#5b21b6'],
  ['#00f5d4', '#3b82f6', '#7c3aed'],
  ['#f72585', '#7209b7', '#4cc9f0'],
  ['#ff6b6b', '#ffd93d', '#ff007f'],
  ['#22d3ee', '#a855f7', '#ec4899'],
  ['#fb7185', '#f97316', '#facc15'],
  ['#34d399', '#06b6d4', '#6366f1'],
  ['#f43f5e', '#8b5cf6', '#0ea5e9'],
];

export function makeCoverSpec(seed = 1, title = '') {
  let h = (seed >>> 0) || 1337;
  for (let i = 0; i < title.length; i++) {
    h = (Math.imul(h ^ title.charCodeAt(i), 2654435761) >>> 0);
  }
  const pal = PALETTES[h % PALETTES.length];
  const angle = 115 + (h % 90);
  const ring = 22 + ((h >> 4) % 40);
  return { c1: pal[0], c2: pal[1], c3: pal[2], angle, ring };
}

export function coverStyle(cover) {
  if (!cover) cover = PALETTES[0];
  const c1 = cover.c1 || '#ff2e63';
  const c2 = cover.c2 || '#ff9a3c';
  const c3 = cover.c3 || '#5b21b6';
  const ang = cover.angle || 135;
  return `radial-gradient(circle at 22% 20%, ${c2}dd 0%, transparent 56%), radial-gradient(circle at 82% 85%, ${c3}ee 0%, transparent 62%), linear-gradient(${ang}deg, ${c1} 0%, ${c3} 100%)`;
}

export async function saveTrack(trackMeta, wavBlob) {
  const db = await openDB();
  const tx = db.transaction(['tracks', 'audio'], 'readwrite');
  tx.objectStore('tracks').put(trackMeta);
  tx.objectStore('audio').put({ id: trackMeta.id, blob: wavBlob });
  await txDone(tx);
  db.close();
  return trackMeta;
}

export async function getAllTracks() {
  const db = await openDB();
  const tx = db.transaction('tracks', 'readonly');
  const list = await reqPromise(tx.objectStore('tracks').getAll());
  db.close();
  list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return list;
}

export async function updateTrack(trackMeta) {
  const db = await openDB();
  const tx = db.transaction('tracks', 'readwrite');
  tx.objectStore('tracks').put(trackMeta);
  await txDone(tx);
  db.close();
}

export async function deleteTrack(id) {
  const db = await openDB();
  const tx = db.transaction(['tracks', 'audio', 'playlists'], 'readwrite');
  tx.objectStore('tracks').delete(id);
  tx.objectStore('audio').delete(id);
  const pls = await reqPromise(tx.objectStore('playlists').getAll());
  for (const pl of pls) {
    if (pl.trackIds.includes(id)) {
      pl.trackIds = pl.trackIds.filter((tid) => tid !== id);
      tx.objectStore('playlists').put(pl);
    }
  }
  await txDone(tx);
  db.close();
}

export async function getTrackAudioBlob(id) {
  const db = await openDB();
  const tx = db.transaction('audio', 'readonly');
  const rec = await reqPromise(tx.objectStore('audio').get(id));
  db.close();
  return rec?.blob || null;
}

export async function getAllPlaylists() {
  const db = await openDB();
  const tx = db.transaction('playlists', 'readonly');
  const list = await reqPromise(tx.objectStore('playlists').getAll());
  db.close();
  list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  return list;
}

export async function savePlaylist(playlist) {
  const db = await openDB();
  const tx = db.transaction('playlists', 'readwrite');
  tx.objectStore('playlists').put(playlist);
  await txDone(tx);
  db.close();
  return playlist;
}

export async function deletePlaylist(id) {
  const db = await openDB();
  const tx = db.transaction('playlists', 'readwrite');
  tx.objectStore('playlists').delete(id);
  await txDone(tx);
  db.close();
}

export function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem('ace_studio_prefs') || '{}');
  } catch {
    return {};
  }
}

export function savePrefs(patch) {
  try {
    const cur = loadPrefs();
    localStorage.setItem('ace_studio_prefs', JSON.stringify({ ...cur, ...patch }));
  } catch {}
}
