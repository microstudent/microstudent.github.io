import { SyncEngine } from './sync-engine.js';
import { AudioEngine, DEMO_TRACKS } from './audio-engine.js';
import { SyncTransport } from './transport.js';

const $ = (id) => document.getElementById(id);

// 部署 Cloudflare Workers 后可把 wss://shareme-sync.<subdomain>.workers.dev/ws 填到这里
// 也支持通过 URL 参数 ?ws=wss://... 动态覆盖
const DEFAULT_CLOUD_WS_URL = 'wss://shareme-sync.leavesgeek.workers.dev/ws';
const queryWsUrl = new URLSearchParams(location.search).get('ws') || '';
const remoteWsUrl = queryWsUrl || DEFAULT_CLOUD_WS_URL || localStorage.getItem('shareme_ws_url') || '';
if (queryWsUrl && /^wss?:\/\//i.test(queryWsUrl)) {
  localStorage.setItem('shareme_ws_url', queryWsUrl);
}

const state = {
  mode: 'lan',
  pin: '',
  roomPin: null,
  role: 'client',
  selfId: null,
  peers: [],
  tracks: [...DEMO_TRACKS],
  currentTrack: DEMO_TRACKS[0],
  anchor: null,
  ntpTimer: null,
  ntpBurstTimers: [],
  scheduledStartTimer: null,
  driftTimer: null,
  uiTimer: null,
  pingSeq: 0,
  isSeeking: false,
};

const syncEngine = new SyncEngine();
const audioEngine = new AudioEngine();
const transport = new SyncTransport(handleTransportMessage);

const deviceName = `Web-${navigator.platform?.slice(0, 6) || 'Device'}-${Math.floor(Math.random() * 90 + 10)}`;

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function updatePinUI() {
  const slots = $('pinDisplay').querySelectorAll('.pin-slot');
  slots.forEach((slot, i) => {
    slot.textContent = state.pin[i] || '';
  });
}

function setMode(mode) {
  state.mode = mode;
  $('modeLanBtn').classList.toggle('active', mode === 'lan');
  $('modeBrowserBtn').classList.toggle('active', mode === 'browser');
  $('modeHint').textContent =
    mode === 'lan'
      ? '同 Wi-Fi / 热点设备输入相同口令自动配对，先加入者自动成为 Host'
      : '纯前端零后端模式：在同一浏览器打开两个标签页，输入相同 4 位口令即可体验同步';
}

function renderPeers() {
  $('peerCount').textContent = String(state.peers.length || 1);
  const ul = $('peerList');
  ul.innerHTML = '';
  for (const peer of state.peers) {
    const li = document.createElement('li');
    const nameSpan = document.createElement('span');
    nameSpan.textContent = peer.name + (peer.id === state.selfId ? ' (本机)' : '');
    const roleSpan = document.createElement('strong');
    roleSpan.textContent = peer.role === 'host' ? 'Host' : 'Client';
    roleSpan.style.color = peer.role === 'host' ? 'var(--ok)' : 'var(--accent)';
    li.append(nameSpan, roleSpan);
    ul.appendChild(li);
  }
  const badge = $('roleBadge');
  badge.textContent = state.role === 'host' ? 'Host (主控)' : 'Client (跟随)';
  badge.className = `role-chip ${state.role}`;
  $('becomeHostBtn').classList.toggle('hidden', state.role === 'host');
}

function renderPlaylist() {
  const ul = $('playlist');
  ul.innerHTML = '';
  for (const track of state.tracks) {
    const li = document.createElement('li');
    li.classList.toggle('active', state.currentTrack?.id === track.id);
    const meta = document.createElement('div');
    meta.className = 'meta';
    const title = document.createElement('strong');
    title.textContent = track.title;
    const artist = document.createElement('span');
    artist.textContent = track.artist || '本地音频';
    meta.append(title, artist);
    const dur = document.createElement('span');
    dur.textContent = track.duration ? formatTime(track.duration) : '音频';
    li.append(meta, dur);
    li.addEventListener('click', () => selectTrack(track));
    ul.appendChild(li);
  }
}

function updateNowPlayingUI() {
  if (state.currentTrack) {
    $('trackTitle').textContent = state.currentTrack.title;
    $('trackArtist').textContent = state.currentTrack.artist || 'ShareMe 同步曲目';
  }
  const playing = Boolean(state.anchor?.isPlaying);
  $('playPauseBtn').textContent = playing ? '⏸' : '▶';
  $('vinylDisc').classList.toggle('playing', playing);
}

function publishHostState(isPlaying, trackPosSec = null) {
  if (state.role !== 'host' || !state.currentTrack) return;
  const pos = trackPosSec !== null ? trackPosSec : audioEngine.getCurrentTime();
  // Schedule future playback so Host & Client start at the exact same server timestamp!
  const leadMs = isPlaying ? Math.max(260, Math.min(550, Math.round((syncEngine.bestRttMs || 100) * 2.5))) : 0;
  const anchor = {
    track: state.currentTrack,
    isPlaying,
    anchorServerTime: syncEngine.toServerNow(performance.now()) + leadMs,
    anchorTrackPos: pos,
    leadMs,
    playbackRate: 1.0,
    playlist: state.tracks.map(({ id, title, artist, duration, url }) => ({
      id,
      title,
      artist,
      duration,
      url,
    })),
  };
  state.anchor = anchor;
  window.__sharemeLastState = anchor;
  if (!isPlaying) {
    clearTimeout(state.scheduledStartTimer);
    audioEngine.pause();
    audioEngine.seek(pos);
  } else if (!remoteWsUrl) {
    // In local LAN / BroadcastChannel mode, server doesn't echo back to sender
    scheduleAnchorPlayback(anchor);
  }
  transport.send({ type: 'sync_state', state: anchor });
  updateNowPlayingUI();
}

function scheduleAnchorPlayback(anchor) {
  clearTimeout(state.scheduledStartTimer);
  audioEngine.loadTrack(anchor.track);

  if (!anchor.isPlaying) {
    audioEngine.pause();
    audioEngine.seek(anchor.anchorTrackPos || 0);
    audioEngine.setPlaybackRate(1.0);
    return;
  }

  const serverNow = syncEngine.toServerNow(performance.now());
  const waitMs = anchor.anchorServerTime - serverNow;

  if (waitMs > 15) {
    audioEngine.pause();
    audioEngine.seek(anchor.anchorTrackPos || 0);
    state.scheduledStartTimer = setTimeout(() => {
      audioEngine.play(anchor.anchorTrackPos || 0);
    }, waitMs);
  } else {
    const expectedPos = syncEngine.computeExpectedPosition(anchor, performance.now());
    audioEngine.play(expectedPos);
  }
}

function applyRemoteAnchor(anchor) {
  if (!anchor || !anchor.track) return;
  state.anchor = anchor;
  if (Array.isArray(anchor.playlist) && anchor.playlist.length > 0) {
    state.tracks = anchor.playlist;
  }
  state.currentTrack = anchor.track;
  scheduleAnchorPlayback(anchor);
  renderPlaylist();
  updateNowPlayingUI();
}

function selectTrack(track) {
  state.currentTrack = track;
  audioEngine.loadTrack(track);
  if (state.role === 'host') {
    publishHostState(true, 0);
  } else {
    transport.send({ type: 'control', action: 'track', track });
  }
  renderPlaylist();
  updateNowPlayingUI();
}

function togglePlayPause() {
  if (!state.currentTrack) {
    state.currentTrack = state.tracks[0];
  }
  const willPlay = !state.anchor?.isPlaying;
  audioEngine.loadTrack(state.currentTrack);
  if (state.role === 'host') {
    // Unlock audio context immediately inside user gesture
    audioEngine.ensureContext();
    publishHostState(willPlay);
  } else {
    audioEngine.ensureContext();
    transport.send({ type: 'control', action: willPlay ? 'play' : 'pause' });
  }
}

function switchTrackByDelta(delta) {
  if (!state.tracks.length) return;
  const idx = state.tracks.findIndex((t) => t.id === state.currentTrack?.id);
  const nextIdx = (Math.max(0, idx) + delta + state.tracks.length) % state.tracks.length;
  selectTrack(state.tracks[nextIdx]);
}

function handleTransportMessage(msg) {
  if (msg.type === 'joined') {
    state.selfId = msg.id;
    state.roomPin = msg.roomPin;
    state.role = msg.role;
    state.peers = msg.peers || [];
    $('roomPinLabel').textContent = msg.roomPin;
    $('pairView').classList.add('hidden');
    $('playerView').classList.remove('hidden');
    renderPeers();
    renderPlaylist();
    if (msg.state) {
      applyRemoteAnchor(msg.state);
    }
    startLoops();
    return;
  }

  if (msg.type === 'room_update') {
    state.peers = msg.peers || [];
    const me = state.peers.find((p) => p.id === state.selfId);
    if (me) state.role = me.role;
    renderPeers();
    return;
  }

  if (msg.type === 'ntp_pong') {
    const t3 = performance.now();
    const res = syncEngine.recordSample(msg.t0, msg.t1, msg.t2, t3);
    $('statRtt').textContent = `${res.bestRttMs.toFixed(1)} ms`;
    $('statOffset').textContent = `${res.offsetMs.toFixed(1)} ms`;
    return;
  }

  if (msg.type === 'sync_state') {
    // In cloud Worker mode, Host also receives the echoed scheduled startAt anchor!
    if (state.role !== 'host' || remoteWsUrl) {
      applyRemoteAnchor(msg.state);
    }
    return;
  }

  if (msg.type === 'control' && state.role === 'host') {
    if (msg.action === 'play') {
      publishHostState(true);
    } else if (msg.action === 'pause') {
      publishHostState(false);
    } else if (msg.action === 'seek' && Number.isFinite(msg.pos)) {
      publishHostState(Boolean(state.anchor?.isPlaying), msg.pos);
    } else if (msg.action === 'track' && msg.track) {
      selectTrack(msg.track);
    }
    return;
  }

  if (msg.type === 'error') {
    $('pairStatus').textContent = msg.message;
  }
}

function sendNtpPing() {
  if (state.mode === 'lan' || state.role !== 'host') {
    transport.send({ type: 'ntp_ping', id: ++state.pingSeq, t0: performance.now() });
  }
}

function startLoops() {
  stopLoops();

  // Burst 5 fast NTP pings immediately so clockOffsetMs locks in within < 1 second
  for (let i = 0; i < 5; i++) {
    state.ntpBurstTimers.push(setTimeout(sendNtpPing, i * 150));
  }
  // Then steady low-frequency heartbeat
  state.ntpTimer = setInterval(sendNtpPing, 2000);

  // Tight drift correction loop (200ms) for both Client and (in cloud mode) Host
  state.driftTimer = setInterval(() => {
    const shouldAlign = state.anchor?.isPlaying && (state.role === 'client' || remoteWsUrl);
    if (shouldAlign) {
      const serverNow = syncEngine.toServerNow(performance.now());
      if (serverNow < state.anchor.anchorServerTime) {
        return; // still waiting for scheduled startAt
      }
      const localPos = audioEngine.getCurrentTime();
      const corr = syncEngine.computeCorrection(localPos, state.anchor, performance.now());
      $('statDrift').textContent = `${corr.driftMs.toFixed(1)} ms`;
      $('statRate').textContent = `${corr.playbackRate.toFixed(3)}×`;
      if (corr.action === 'seek') {
        audioEngine.seek(corr.targetPos);
        audioEngine.setPlaybackRate(1.0);
      } else {
        audioEngine.setPlaybackRate(corr.playbackRate);
      }
    } else if (state.role === 'host') {
      $('statDrift').textContent = '0.0 ms';
      $('statRate').textContent = '1.000×';
    }
  }, 200);

  // UI progress & VU meters
  state.uiTimer = setInterval(() => {
    const cur = audioEngine.getCurrentTime();
    const dur = audioEngine.getDuration() || state.currentTrack?.duration || 0;
    $('currentTime').textContent = formatTime(cur);
    $('totalTime').textContent = formatTime(dur);
    if (!state.isSeeking && dur > 0) {
      $('seekBar').max = String(dur);
      $('seekBar').value = String(cur);
    }
    const levels = audioEngine.getLevels();
    $('vuLeft').style.width = `${Math.round(levels.left * 100)}%`;
    $('vuRight').style.width = `${Math.round(levels.right * 100)}%`;
  }, 80);
}

function stopLoops() {
  clearInterval(state.ntpTimer);
  clearInterval(state.driftTimer);
  clearInterval(state.uiTimer);
  clearTimeout(state.scheduledStartTimer);
  for (const t of state.ntpBurstTimers) clearTimeout(t);
  state.ntpBurstTimers = [];
}

async function joinRoom(pin) {
  $('pairStatus').textContent = `正在加入房间 ${pin}...`;
  try {
    await transport.connect(state.mode, pin, deviceName, remoteWsUrl);
  } catch (err) {
    $('pairStatus').textContent = err.message || '连接失败';
    state.pin = '';
    updatePinUI();
  }
}

function handleDialKey(key) {
  if (key === 'clear') {
    state.pin = '';
  } else if (key === 'back') {
    state.pin = state.pin.slice(0, -1);
  } else if (/^\d$/.test(key) && state.pin.length < 4) {
    state.pin += key;
  }
  updatePinUI();
  if (state.pin.length === 4) {
    joinRoom(state.pin);
  }
}

function setStereo(left, right) {
  $('leftVol').value = String(left);
  $('rightVol').value = String(right);
  $('leftVolVal').textContent = `${left}%`;
  $('rightVolVal').textContent = `${right}%`;
  audioEngine.setStereoVolume(left, right);
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.l) === left && Number(btn.dataset.r) === right);
  });
}

// Event bindings
$('modeLanBtn').addEventListener('click', () => setMode('lan'));
$('modeBrowserBtn').addEventListener('click', () => setMode('browser'));
$('dialpad').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-key]');
  if (btn) handleDialKey(btn.dataset.key);
});
window.addEventListener('keydown', (e) => {
  if ($('pairView').classList.contains('hidden')) return;
  if (/^\d$/.test(e.key)) handleDialKey(e.key);
  else if (e.key === 'Backspace') handleDialKey('back');
  else if (e.key === 'Escape') handleDialKey('clear');
});

$('playPauseBtn').addEventListener('click', togglePlayPause);
$('prevBtn').addEventListener('click', () => switchTrackByDelta(-1));
$('nextBtn').addEventListener('click', () => switchTrackByDelta(1));
$('becomeHostBtn').addEventListener('click', () => transport.send({ type: 'become_host' }));
$('leaveRoomBtn').addEventListener('click', () => {
  stopLoops();
  audioEngine.pause();
  transport.disconnect();
  syncEngine.reset();
  state.pin = '';
  state.anchor = null;
  updatePinUI();
  $('pairStatus').textContent = '已离开房间';
  $('playerView').classList.add('hidden');
  $('pairView').classList.remove('hidden');
});

$('seekBar').addEventListener('input', () => {
  state.isSeeking = true;
});
$('seekBar').addEventListener('change', (e) => {
  const pos = Number(e.target.value);
  state.isSeeking = false;
  audioEngine.seek(pos);
  if (state.role === 'host') {
    publishHostState(Boolean(state.anchor?.isPlaying), pos);
  } else {
    transport.send({ type: 'control', action: 'seek', pos });
  }
});

$('leftVol').addEventListener('input', (e) => setStereo(Number(e.target.value), Number($('rightVol').value)));
$('rightVol').addEventListener('input', (e) => setStereo(Number($('leftVol').value), Number(e.target.value)));
document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => setStereo(Number(btn.dataset.l), Number(btn.dataset.r)));
});

$('fileInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  let url = '';
  if (state.mode === 'lan') {
    try {
      const resp = await fetch(`/api/audio?room=${encodeURIComponent(state.roomPin || '0000')}&name=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'audio/mpeg' },
        body: file,
      });
      if (!resp.ok) throw new Error('上传失败');
      const data = await resp.json();
      url = data.url;
    } catch {
      url = URL.createObjectURL(file);
    }
  } else {
    url = URL.createObjectURL(file);
  }
  const track = {
    id: `local-${Date.now()}`,
    title: file.name.replace(/\.[^.]+$/, ''),
    artist: state.mode === 'lan' ? '局域网共享音频' : '本地音频（仅本机/同源）',
    url,
  };
  state.tracks.push(track);
  selectTrack(track);
  e.target.value = '';
});

// Auto-switch to pure-frontend BroadcastChannel mode on static hosts unless a remote WSS URL is configured
if (
  !remoteWsUrl &&
  (location.protocol === 'file:' ||
    location.hostname.endsWith('github.io') ||
    location.pathname.includes('/playground/'))
) {
  setMode('browser');
} else if (remoteWsUrl) {
  setMode('lan');
  $('modeHint').textContent = `已连接云端信令服务（跨公网 / 跨手机实时同步）：${remoteWsUrl}`;
}
renderPlaylist();
updateNowPlayingUI();
