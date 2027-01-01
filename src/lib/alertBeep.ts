let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (!audioCtx) {
    const AudioCtxConstructor =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtxConstructor) audioCtx = new AudioCtxConstructor();
  }
  return audioCtx;
}

/**
 * Two loud 880 Hz beeps for a new website order, booking or alert. Browsers keep audio suspended until the
 * page has had a click, so the first alert after a fresh load may stay silent; errors are ignored.
 */
export function playAlertBeep(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    for (const start of [ctx.currentTime, ctx.currentTime + 0.45]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, start);

      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(1, start + 0.03);
      gain.gain.setValueAtTime(1, start + 0.27);
      gain.gain.linearRampToValueAtTime(0, start + 0.32);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + 0.32);
    }
  } catch {
    // Ignore audio errors
  }
}
