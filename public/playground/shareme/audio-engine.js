/**
 * Web Audio API engine with:
 * - TRUE independent Left / Right stereo volume control (works identically for Host & Client)
 * - HTMLAudioElement playback (supports local Blob URLs and LAN HTTP Range streams)
 * - Built-in zero-dependency procedural demo tracks (synthesized into WAV Blob URLs)
 */
export const DEMO_TRACKS = [
  {
    id: 'demo-sunrise',
    title: 'Morning Electric Piano (Demo)',
    artist: 'ShareMe Synth',
    duration: 24,
    bpm: 96,
    chords: [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 392.0],  // G6
    ],
  },
  {
    id: 'demo-stereo-test',
    title: 'Stereo L/R Ping-Pong Test',
    artist: 'ShareMe Diagnostics',
    duration: 16,
    isStereoTest: true,
  },
];

function writeString(view, offset, str) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeWavStereo(left, right, sampleRate) {
  const numFrames = left.length;
  const buffer = new ArrayBuffer(44 + numFrames * 4);
  const view = new DataView(buffer);

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + numFrames * 4, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 2, true); // stereo
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, 'data');
  view.setUint32(40, numFrames * 4, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(offset, l * 0x7fff, true);
    view.setInt16(offset + 2, r * 0x7fff, true);
    offset += 4;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export function synthesizeDemoWavUrl(track, sampleRate = 22050) {
  const totalSamples = Math.floor(track.duration * sampleRate);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  if (track.isStereoTest) {
    // Alternates tone between LEFT and RIGHT every 2 seconds so users can verify L/R split!
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      const segment = Math.floor(t / 2);
      const localT = t % 2;
      const env = Math.sin(Math.min(1, localT / 0.05) * (Math.PI / 2)) * Math.exp(-localT * 1.4);
      const isLeft = segment % 2 === 0;
      const freq = isLeft ? 440 : 659.25;
      const sample = (Math.sin(2 * Math.PI * freq * t) * 0.45 + Math.sin(4 * Math.PI * freq * t) * 0.12) * env;
      if (isLeft) {
        left[i] = sample;
        right[i] = 0;
      } else {
        left[i] = 0;
        right[i] = sample;
      }
    }
  } else {
    const beatDur = 60 / track.bpm;
    const barDur = beatDur * 4;
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      const barIndex = Math.floor(t / barDur) % track.chords.length;
      const barT = t % barDur;
      const chord = track.chords[barIndex];

      let padL = 0;
      let padR = 0;
      const chordEnv = Math.min(1, barT / 0.08) * Math.exp(-barT * 0.55);
      for (let c = 0; c < chord.length; c++) {
        const f = chord[c];
        const w = Math.sin(2 * Math.PI * f * t) * 0.12 + Math.sin(4 * Math.PI * f * t) * 0.03;
        const pan = c / (chord.length - 1);
        padL += w * Math.cos(pan * Math.PI * 0.5) * chordEnv;
        padR += w * Math.sin(pan * Math.PI * 0.5) * chordEnv;
      }

      // Soft pulsing kick & pluck for clear rhythmic sync verification
      const beatT = t % beatDur;
      const kick = Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-beatT * 28)) * beatT) * Math.exp(-beatT * 10) * 0.25;
      const arpIndex = Math.floor(t / (beatDur / 2)) % chord.length;
      const arpT = t % (beatDur / 2);
      const arpFreq = chord[arpIndex] * 2;
      const arp = Math.sin(2 * Math.PI * arpFreq * t) * Math.exp(-arpT * 9) * 0.12;

      left[i] = padL + kick + (arpIndex % 2 === 0 ? arp : arp * 0.35);
      right[i] = padR + kick + (arpIndex % 2 === 1 ? arp : arp * 0.35);
    }
  }

  return URL.createObjectURL(encodeWavStereo(left, right, sampleRate));
}

export class AudioEngine {
  constructor() {
    this.audio = new Audio();
    this.audio.crossOrigin = 'anonymous';
    this.audio.preload = 'auto';
    this.audio.loop = true;

    this.ctx = null;
    this.source = null;
    this.splitter = null;
    this.leftGain = null;
    this.rightGain = null;
    this.merger = null;
    this.leftAnalyser = null;
    this.rightAnalyser = null;
    this.demoUrls = new Map();

    this.leftVolume = 1.0;
    this.rightVolume = 1.0;
    this.currentTrackId = null;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.source = this.ctx.createMediaElementSource(this.audio);
      this.splitter = this.ctx.createChannelSplitter(2);
      this.leftGain = this.ctx.createGain();
      this.rightGain = this.ctx.createGain();
      this.merger = this.ctx.createChannelMerger(2);
      this.leftAnalyser = this.ctx.createAnalyser();
      this.rightAnalyser = this.ctx.createAnalyser();
      this.leftAnalyser.fftSize = 64;
      this.rightAnalyser.fftSize = 64;

      this.leftGain.gain.value = this.leftVolume;
      this.rightGain.gain.value = this.rightVolume;

      this.source.connect(this.splitter);
      this.splitter.connect(this.leftGain, 0);
      this.splitter.connect(this.rightGain, 1);
      this.leftGain.connect(this.leftAnalyser);
      this.rightGain.connect(this.rightAnalyser);
      this.leftAnalyser.connect(this.merger, 0, 0);
      this.rightAnalyser.connect(this.merger, 0, 1);
      this.merger.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  getTrackUrl(track) {
    if (track.url) return track.url;
    if (track.id && track.id.startsWith('demo-')) {
      if (!this.demoUrls.has(track.id)) {
        const meta = DEMO_TRACKS.find((t) => t.id === track.id) || DEMO_TRACKS[0];
        this.demoUrls.set(track.id, synthesizeDemoWavUrl(meta));
      }
      return this.demoUrls.get(track.id);
    }
    return '';
  }

  loadTrack(track) {
    if (!track) return;
    if (this.currentTrackId === track.id && this.audio.src) return;
    const url = this.getTrackUrl(track);
    if (!url) return;
    this.currentTrackId = track.id;
    this.audio.src = url;
    this.audio.load();
  }

  async play(startPosSec = null) {
    this.ensureContext();
    if (startPosSec !== null && Number.isFinite(startPosSec)) {
      this.seek(startPosSec);
    }
    try {
      await this.audio.play();
    } catch {
      // Browser autoplay policy may block until user gesture.
    }
  }

  pause() {
    this.audio.pause();
  }

  seek(posSec) {
    if (!Number.isFinite(posSec)) return;
    const duration = this.audio.duration;
    const target = Number.isFinite(duration) && duration > 0 ? posSec % duration : Math.max(0, posSec);
    if (Math.abs(this.audio.currentTime - target) > 0.01) {
      this.audio.currentTime = target;
    }
  }

  setPlaybackRate(rate) {
    const clamped = Math.max(0.95, Math.min(1.05, rate));
    if (Math.abs(this.audio.playbackRate - clamped) > 0.001) {
      this.audio.playbackRate = clamped;
    }
  }

  setStereoVolume(leftPercent, rightPercent) {
    this.leftVolume = Math.max(0, Math.min(1, leftPercent / 100));
    this.rightVolume = Math.max(0, Math.min(1, rightPercent / 100));
    if (this.leftGain && this.rightGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.leftGain.gain.setTargetAtTime(this.leftVolume, now, 0.015);
      this.rightGain.gain.setTargetAtTime(this.rightVolume, now, 0.015);
    }
  }

  getCurrentTime() {
    return this.audio.currentTime || 0;
  }

  getDuration() {
    return Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
  }

  getLevels() {
    if (!this.leftAnalyser || !this.rightAnalyser) {
      return { left: 0, right: 0 };
    }
    const bufL = new Uint8Array(this.leftAnalyser.frequencyBinCount);
    const bufR = new Uint8Array(this.rightAnalyser.frequencyBinCount);
    this.leftAnalyser.getByteTimeDomainData(bufL);
    this.rightAnalyser.getByteTimeDomainData(bufR);
    let maxL = 0;
    let maxR = 0;
    for (let i = 0; i < bufL.length; i++) {
      maxL = Math.max(maxL, Math.abs(bufL[i] - 128) / 128);
      maxR = Math.max(maxR, Math.abs(bufR[i] - 128) / 128);
    }
    return { left: Math.min(1, maxL * 1.8), right: Math.min(1, maxR * 1.8) };
  }
}
