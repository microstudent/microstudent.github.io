/**
 * NTP-style RTT clock calibration + Anchor-based smooth drift correction.
 * Pure ES module (works identically in Browser and Node.js).
 */
export class SyncEngine {
  constructor({ maxSamples = 12, deadbandMs = 12, seekThresholdMs = 150 } = {}) {
    this.maxSamples = maxSamples;
    this.deadbandMs = deadbandMs;
    this.seekThresholdMs = seekThresholdMs;
    this.samples = [];
    this.clockOffsetMs = 0; // estimatedServerNow = localNow + clockOffsetMs
    this.bestRttMs = null;
    this.lastDriftMs = 0;
  }

  reset() {
    this.samples = [];
    this.clockOffsetMs = 0;
    this.bestRttMs = null;
    this.lastDriftMs = 0;
  }

  /**
   * Record one NTP ping-pong round trip:
   * - t0: client send time (monotonic ms)
   * - t1: server receive time (monotonic ms)
   * - t2: server send time (monotonic ms)
   * - t3: client receive time (monotonic ms)
   */
  recordSample(t0, t1, t2, t3) {
    const rtt = Math.max(0, t3 - t0 - (t2 - t1));
    const offset = (t1 - t0 + (t2 - t3)) / 2;

    this.samples.push({ rtt, offset, ts: t3 });
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }

    // Use median offset of the lowest-RTT half of samples to reject jitter spikes.
    const sortedByRtt = [...this.samples].sort((a, b) => a.rtt - b.rtt);
    const keepCount = Math.max(1, Math.ceil(sortedByRtt.length / 2));
    const best = sortedByRtt.slice(0, keepCount);
    const offsets = best.map((s) => s.offset).sort((a, b) => a - b);
    const mid = Math.floor(offsets.length / 2);

    this.clockOffsetMs =
      offsets.length % 2 === 0 ? (offsets[mid - 1] + offsets[mid]) / 2 : offsets[mid];
    this.bestRttMs = sortedByRtt[0].rtt;

    return {
      rttMs: rtt,
      offsetMs: this.clockOffsetMs,
      bestRttMs: this.bestRttMs,
    };
  }

  /** Convert local monotonic ms to estimated server monotonic ms. */
  toServerNow(localNowMs) {
    return localNowMs + this.clockOffsetMs;
  }

  /**
   * Compute expected track position (seconds) from a playback anchor.
   */
  computeExpectedPosition(anchor, localNowMs) {
    if (!anchor) return 0;
    if (!anchor.isPlaying) {
      return Math.max(0, anchor.anchorTrackPos || 0);
    }
    const serverNow = this.toServerNow(localNowMs);
    const elapsedSec = Math.max(0, (serverNow - anchor.anchorServerTime) / 1000);
    return Math.max(0, (anchor.anchorTrackPos || 0) + elapsedSec * (anchor.playbackRate || 1));
  }

  /**
   * Decide how the client should adjust playback to match expectedPos.
   * Returns { action: 'hold' | 'rate' | 'seek', driftMs, targetPos, playbackRate }
   */
  computeCorrection(localPosSec, anchor, localNowMs) {
    const targetPos = this.computeExpectedPosition(anchor, localNowMs);
    const driftMs = (localPosSec - targetPos) * 1000;
    this.lastDriftMs = driftMs;

    if (!anchor || !anchor.isPlaying) {
      return { action: 'hold', driftMs, targetPos, playbackRate: 1.0 };
    }

    const absDrift = Math.abs(driftMs);
    if (absDrift <= this.deadbandMs) {
      return { action: 'hold', driftMs, targetPos, playbackRate: 1.0 };
    }

    if (absDrift > this.seekThresholdMs) {
      return { action: 'seek', driftMs, targetPos, playbackRate: 1.0 };
    }

    // Smoothly nudge playbackRate (within ±5%) to gently converge without clicks/pops.
    const adjustment = Math.min(0.05, Math.max(0.01, absDrift / 1000 * 0.5));
    const playbackRate = driftMs > 0 ? 1 - adjustment : 1 + adjustment;
    return { action: 'rate', driftMs, targetPos, playbackRate };
  }
}
