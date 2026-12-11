let sharedAudioCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx) {
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  }
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function playTone(
  freq: number,
  durationSec: number,
  delaySec = 0,
  volume = 0.06,
  type: OscillatorType = 'sine',
) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.015);
  } catch {
    // Ignore audio context blocks in restricted environments
  }
}

export function playAddSound(): void {
  playTone(784, 0.08, 0, 0.06, 'triangle');
  playTone(1046.5, 0.12, 0.06, 0.06, 'sine');
}

export function playScanSound(): void {
  playTone(880, 0.06, 0, 0.07, 'sine');
  playTone(1318.5, 0.11, 0.055, 0.07, 'sine');
}

export function playRemoveSound(): void {
  playTone(523.25, 0.07, 0, 0.05, 'triangle');
  playTone(392, 0.09, 0.055, 0.045, 'triangle');
}

export function playSaleCompleteSound(): void {
  playTone(523.25, 0.09, 0, 0.06, 'sine');
  playTone(659.25, 0.09, 0.07, 0.06, 'sine');
  playTone(783.99, 0.1, 0.14, 0.065, 'sine');
  playTone(1046.5, 0.18, 0.21, 0.07, 'sine');
}

export function playActionSound(): void {
  playTone(698.46, 0.055, 0, 0.04, 'sine');
}

export function playErrorSound(): void {
  playTone(260, 0.09, 0, 0.05, 'sawtooth');
  playTone(210, 0.12, 0.095, 0.05, 'sawtooth');
}
