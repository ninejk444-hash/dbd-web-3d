export type SoundtrackMood = 'lobby' | 'trial_quiet' | 'summary_loss' | 'summary_win' | 'silent';

interface BarChord {
  bass: number;
  pad: number[];
  /** Sparse 6-step (6/8 waltz-dirge) melody notes in Hz (0 = rest) */
  melody: number[];
  /** Optional ghostly music-box echo frequency (0 = none) */
  bell: number;
  bellStep: number;
}

// Original melancholic & eerie 8-bar composition in D Natural Minor / Harmonic Minor:
// "Ashes Before Dawn" — lonely weeping felt piano + dark detuned cello pads + distant cracked music-box bells.
const SCORE_BARS: ReadonlyArray<BarChord> = [
  // Bar 1: Dm(add9) — cold, solitary, mourning
  {
    bass: 73.42, // D2
    pad: [146.83, 220.0, 349.23], // D3, A3, F4
    melody: [440.0, 0, 349.23, 329.63, 0, 293.66], // A4 - F4 E4 - D4
    bell: 880.0, // A5
    bellStep: 3,
  },
  // Bar 2: Bbmaj7 — bittersweet ache, fading hope before dawn
  {
    bass: 58.27, // Bb1
    pad: [116.54, 174.61, 293.66], // Bb2, F3, D4
    melody: [349.23, 0, 329.63, 293.66, 0, 220.0], // F4 - E4 D4 - A3
    bell: 698.46, // F5
    bellStep: 4,
  },
  // Bar 3: Gm7 — sinking sorrow, heavy fog
  {
    bass: 49.0, // G1
    pad: [146.83, 196.0, 233.08], // D3, G3, Bb3
    melody: [293.66, 0, 349.23, 392.0, 0, 349.23], // D4 - F4 G4 - F4
    bell: 783.99, // G5
    bellStep: 3,
  },
  // Bar 4: A7(b9) — eerie unsettling horror tension
  {
    bass: 55.0, // A1
    pad: [138.59, 220.0, 233.08], // C#3, A3, Bb3 (tritone/b9 chill!)
    melody: [329.63, 0, 277.18, 0, 233.08, 220.0], // E4 - C#4 - Bb3 A3
    bell: 932.33, // Bb5 (distant haunting chill)
    bellStep: 4,
  },
  // Bar 5: Dm — quiet grief
  {
    bass: 73.42, // D2
    pad: [146.83, 174.61, 220.0], // D3, F3, A3
    melody: [587.33, 0, 523.25, 440.0, 0, 349.23], // D5 - C5 A4 - F4
    bell: 1174.66, // D6 (whisper soft)
    bellStep: 2,
  },
  // Bar 6: C(add9) / E — hollow cold wind
  {
    bass: 65.41, // C2
    pad: [130.81, 196.0, 293.66], // C3, G3, D4
    melody: [392.0, 0, 329.63, 293.66, 0, 261.63], // G4 - E4 D4 - C4
    bell: 659.25, // E5
    bellStep: 4,
  },
  // Bar 7: Bbmaj7(#11) — eerie fragile beauty
  {
    bass: 58.27, // Bb1
    pad: [116.54, 174.61, 329.63], // Bb2, F3, E4
    melody: [349.23, 0, 440.0, 329.63, 0, 293.66], // F4 - A4 E4 - D4
    bell: 880.0, // A5
    bellStep: 3,
  },
  // Bar 8: Asus4 -> A7 — lingering shadow before loop resolves
  {
    bass: 55.0, // A1
    pad: [110.0, 164.81, 277.18], // A2, E3, C#4
    melody: [293.66, 0, 277.18, 0, 220.0, 0], // D4 - C#4 - A3 -
    bell: 554.37, // C#5
    bellStep: 2,
  },
];

// Bittersweet dawn-after-the-storm variation for Victory summary (still haunting & melancholic)
const DAWN_WIN_BARS: ReadonlyArray<BarChord> = [
  {
    bass: 73.42, // D2
    pad: [146.83, 220.0, 329.63], // Dm9
    melody: [440.0, 0, 523.25, 587.33, 0, 440.0],
    bell: 1046.5,
    bellStep: 3,
  },
  {
    bass: 58.27, // Bb1
    pad: [116.54, 174.61, 293.66], // Bbmaj7
    melody: [349.23, 0, 440.0, 329.63, 0, 293.66],
    bell: 880.0,
    bellStep: 4,
  },
  {
    bass: 87.31, // F2
    pad: [174.61, 220.0, 329.63], // Fmaj7
    melody: [523.25, 0, 440.0, 392.0, 0, 349.23],
    bell: 783.99,
    bellStep: 3,
  },
  {
    bass: 65.41, // C2
    pad: [130.81, 196.0, 293.66], // Cadd9
    melody: [329.63, 0, 293.66, 0, 220.0, 0],
    bell: 659.25,
    bellStep: 2,
  },
];

/**
 * Procedural Melancholic & Eerie Horror Soundtrack Engine ("Ashes Before Dawn").
 * Uses a real stereo Convolution Reverb (synthesized dark cathedral impulse response),
 * weeping dark cello pads, tape-wobble felt piano notes, and ghostly music-box echoes.
 * Dynamically adapts to Lobby, Quiet Trial Fog (auto-ducked under Terror/Chase), and Summary moods.
 */
export class HorrorSoundtrack {
  private ctx: AudioContext;
  private busGain: GainNode;
  private dryGain: GainNode;
  private wetGain: GainNode;
  private reverbNode: ConvolverNode;
  private toneFilter: BiquadFilterNode;
  private noiseBuffer: AudioBuffer | null;

  // Continuous subtle eerie bowed-glass drone for lobby/fog atmosphere
  private droneOsc1: OscillatorNode;
  private droneOsc2: OscillatorNode;
  private droneGain: GainNode;
  private droneLfo: OscillatorNode;

  private mood: SoundtrackMood = 'lobby';
  private duckLevel = 0; // 0 = full music, 1 = fully ducked by Terror/Chase
  private stepTimer = 0.45; // short fade-in breath before first note
  private barIndex = 0;
  private stepInBar = 0;
  private barCycleCount = 0;
  private disposed = false;

  constructor(ctx: AudioContext, destination: AudioNode, noiseBuffer: AudioBuffer | null) {
    this.ctx = ctx;
    this.noiseBuffer = noiseBuffer;

    this.busGain = ctx.createGain();
    this.busGain.gain.value = 0.0001;

    // Gentle dark tape lowpass smoothing across the entire soundtrack
    this.toneFilter = ctx.createBiquadFilter();
    this.toneFilter.type = 'lowpass';
    this.toneFilter.frequency.value = 2850;
    this.toneFilter.Q.value = 0.6;

    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 0.56;

    this.wetGain = ctx.createGain();
    this.wetGain.gain.value = 0.72;

    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = this.createDarkHallImpulse(ctx, 4.2, 2.7);

    this.toneFilter.connect(this.dryGain);
    this.toneFilter.connect(this.reverbNode);
    this.reverbNode.connect(this.wetGain);
    this.dryGain.connect(this.busGain);
    this.wetGain.connect(this.busGain);
    this.busGain.connect(destination);

    // Subtle haunting D2/A2 bowed glass bed (barely audible, glues chords together in mist)
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.032;

    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 260;

    this.droneOsc1 = ctx.createOscillator();
    this.droneOsc1.type = 'sine';
    this.droneOsc1.frequency.value = 73.42; // D2

    this.droneOsc2 = ctx.createOscillator();
    this.droneOsc2.type = 'triangle';
    this.droneOsc2.frequency.value = 110.25; // slightly eerie detuned A2

    this.droneLfo = ctx.createOscillator();
    this.droneLfo.type = 'sine';
    this.droneLfo.frequency.value = 0.11;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.014;
    this.droneLfo.connect(lfoDepth);
    lfoDepth.connect(this.droneGain.gain);

    this.droneOsc1.connect(droneFilter);
    this.droneOsc2.connect(droneFilter);
    droneFilter.connect(this.droneGain);
    this.droneGain.connect(this.toneFilter);

    this.droneOsc1.start();
    this.droneOsc2.start();
    this.droneLfo.start();

    this.applyMoodGainImmediate();
  }

  private createDarkHallImpulse(ctx: AudioContext, durationSec: number, decay: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const impulse = ctx.createBuffer(2, length, rate);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay) * (1 - Math.exp(-i / (rate * 0.025)));
        const white = Math.random() * 2 - 1;
        // Progressive dark high-frequency absorption like a cavernous foggy stone hall
        const alpha = 0.18 - t * 0.12;
        lp += alpha * (white - lp);
        data[i] = lp * env * 0.9;
      }
    }
    return impulse;
  }

  setMood(mood: SoundtrackMood): void {
    if (this.mood === mood) return;
    const prev = this.mood;
    this.mood = mood;
    if (mood === 'summary_win' || mood === 'summary_loss') {
      this.barIndex = 0;
      this.stepInBar = 0;
      this.stepTimer = 0.35;
    } else if (prev === 'summary_win' || prev === 'summary_loss') {
      this.barIndex = 0;
      this.stepInBar = 0;
      this.stepTimer = 0.55;
    }
    this.updateTargetGain();
  }

  setTerrorDucking(terrorIntensity: number, inChase: boolean): void {
    const targetDuck = inChase ? 1.0 : Math.min(1, Math.max(0, (terrorIntensity - 0.06) * 1.45));
    if (Math.abs(targetDuck - this.duckLevel) > 0.01) {
      this.duckLevel = targetDuck;
      this.updateTargetGain();
    }
  }

  private computeTargetVolume(): number {
    switch (this.mood) {
      case 'lobby':
        return 0.72;
      case 'summary_loss':
        return 0.66;
      case 'summary_win':
        return 0.62;
      case 'trial_quiet':
        // Subtle haunting fog underscore that completely yields to Terror/Chase
        return 0.25 * (1 - this.duckLevel);
      case 'silent':
      default:
        return 0.0001;
    }
  }

  private applyMoodGainImmediate(): void {
    const now = this.ctx.currentTime;
    const target = Math.max(0.0001, this.computeTargetVolume());
    this.busGain.gain.setTargetAtTime(target, now, 0.8);
  }

  private updateTargetGain(): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const target = Math.max(0.0001, this.computeTargetVolume());
    // Fast duck when Terror hits; slow haunting swell when silence returns
    const timeConst = this.duckLevel > 0.4 && this.mood === 'trial_quiet' ? 0.22 : 0.9;
    this.busGain.gain.setTargetAtTime(target, now, timeConst);

    // Darken filter slightly during gameplay & defeat summary
    const targetCutoff =
      this.mood === 'trial_quiet' ? 1650 : this.mood === 'summary_loss' ? 1950 : this.mood === 'summary_win' ? 3200 : 2750;
    this.toneFilter.frequency.setTargetAtTime(targetCutoff, now, 0.6);
  }

  update(dt: number): void {
    if (this.disposed || this.mood === 'silent') return;
    if (this.ctx.state !== 'running') return;
    // Skip scheduling notes when completely ducked under heavy chase music
    if (this.mood === 'trial_quiet' && this.duckLevel > 0.92) return;

    this.stepTimer -= dt;
    if (this.stepTimer > 0) return;

    const bars = this.mood === 'summary_win' ? DAWN_WIN_BARS : SCORE_BARS;
    const bar = bars[this.barIndex % bars.length];

    // Mournful slow 6/8 waltz-dirge pulse (~0.76s per eighth-beat in lobby, slower in grief/fog)
    const baseBeatSec =
      this.mood === 'summary_loss'
        ? 0.92
        : this.mood === 'trial_quiet'
          ? 0.88
          : this.mood === 'summary_win'
            ? 0.74
            : 0.78;
    // Subtle human rubato breathing
    this.stepTimer = baseBeatSec * (0.96 + Math.random() * 0.09);

    const now = this.ctx.currentTime;
    const barDur = baseBeatSec * 6;

    // On beat 0 of every bar: swell the weeping dark cello/strings pad + deep bass note
    if (this.stepInBar === 0) {
      this.playDarkCelloPad(bar.bass, bar.pad, now, barDur * 1.15);
    }

    // Play sparse weeping felt-piano melody (in trial_quiet, play even more sparsely so fog stays eerie)
    const noteFreq = bar.melody[this.stepInBar];
    if (noteFreq > 0) {
      const skipInFog = this.mood === 'trial_quiet' && this.stepInBar >= 3 && Math.random() < 0.45;
      if (!skipInFog) {
        const vel =
          this.stepInBar === 0
            ? 0.21
            : this.stepInBar === 3
              ? 0.16
              : 0.125;
        const dropOctave = this.mood === 'summary_loss' ? 0.5 : 1;
        this.playFeltPianoNote(noteFreq * dropOctave, now, vel, baseBeatSec * 3.8);
      }
    }

    // Ghostly cracked music-box / bowed-glass echo on alternate cycles for eerie chills
    if (
      bar.bell > 0 &&
      this.stepInBar === bar.bellStep &&
      (this.mood !== 'trial_quiet' || this.barCycleCount % 2 === 0)
    ) {
      const bellGain = this.mood === 'trial_quiet' ? 0.042 : 0.058;
      this.playHauntedBell(bar.bell, now + 0.06, bellGain, baseBeatSec * 4.4);
    }

    // Occasional faint eerie reverse-sigh / bowed dissonance on Bar 4 & Bar 8 in Lobby & Fog
    if ((this.barIndex % 4 === 3) && this.stepInBar === 4 && this.mood !== 'summary_win') {
      this.playEerieStringSigh(bar.pad[bar.pad.length - 1] * 2, now, baseBeatSec * 3.2);
    }

    this.stepInBar++;
    if (this.stepInBar >= 6) {
      this.stepInBar = 0;
      this.barIndex = (this.barIndex + 1) % bars.length;
      if (this.barIndex === 0) {
        this.barCycleCount++;
      }
    }
  }

  /**
   * Warm detuned dark cello + melancholic string pad with slow sighing envelope
   */
  private playDarkCelloPad(bassFreq: number, chordFreqs: number[], start: number, dur: number): void {
    const padFilter = this.ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(240, start);
    padFilter.frequency.linearRampToValueAtTime(520, start + dur * 0.42);
    padFilter.frequency.exponentialRampToValueAtTime(210, start + dur);
    padFilter.Q.value = 0.9;

    const padEnv = this.ctx.createGain();
    padEnv.gain.setValueAtTime(0.0001, start);
    padEnv.gain.linearRampToValueAtTime(0.115, start + dur * 0.36);
    padEnv.gain.setValueAtTime(0.11, start + dur * 0.62);
    padEnv.gain.exponentialRampToValueAtTime(0.0001, start + dur + 0.35);

    padFilter.connect(padEnv);
    padEnv.connect(this.toneFilter);

    // Deep sub-cello root
    const bass = this.ctx.createOscillator();
    bass.type = 'triangle';
    bass.frequency.setValueAtTime(bassFreq, start);
    const bassGain = this.ctx.createGain();
    bassGain.gain.value = 0.72;
    bass.connect(bassGain);
    bassGain.connect(padFilter);
    bass.start(start);
    bass.stop(start + dur + 0.4);

    // Gently detuned bowed string triad
    for (let i = 0; i < chordFreqs.length; i++) {
      const f = chordFreqs[i];
      for (const detuneCents of [-5.5, 5.5]) {
        const osc = this.ctx.createOscillator();
        osc.type = i === 0 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(f, start);
        osc.detune.setValueAtTime(detuneCents, start);

        const vGain = this.ctx.createGain();
        vGain.gain.value = i === 0 ? 0.16 : 0.22;
        osc.connect(vGain);
        vGain.connect(padFilter);
        osc.start(start);
        osc.stop(start + dur + 0.4);
      }
    }
  }

  /**
   * Lonely, intimate felt-piano note with soft analog tape pitch drift & muted hammer thud
   */
  private playFeltPianoNote(freq: number, start: number, velocity: number, dur: number): void {
    // Slight vintage horror tape detune (-4..+4 cents)
    const driftRatio = 1 + (Math.random() - 0.5) * 0.0038;
    const f0 = freq * driftRatio;

    const noteFilter = this.ctx.createBiquadFilter();
    noteFilter.type = 'lowpass';
    noteFilter.frequency.setValueAtTime(Math.min(2600, f0 * 4.5), start);
    noteFilter.frequency.exponentialRampToValueAtTime(Math.max(280, f0 * 1.45), start + dur * 0.85);
    noteFilter.Q.value = 0.7;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(velocity, start + 0.022);
    env.gain.exponentialRampToValueAtTime(velocity * 0.34, start + dur * 0.38);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    noteFilter.connect(env);
    env.connect(this.toneFilter);

    // Warm fundamental + soft octave harmonic + quiet 3rd partial
    const partials: Array<{ mult: number; type: OscillatorType; gain: number; detune: number }> = [
      { mult: 1, type: 'sine', gain: 0.82, detune: 0 },
      { mult: 1, type: 'triangle', gain: 0.26, detune: -3.2 },
      { mult: 2, type: 'sine', gain: 0.24, detune: 2.1 },
      { mult: 3, type: 'sine', gain: 0.06, detune: -1.5 },
    ];

    for (const p of partials) {
      const osc = this.ctx.createOscillator();
      osc.type = p.type;
      osc.frequency.setValueAtTime(f0 * p.mult, start);
      osc.detune.setValueAtTime(p.detune, start);
      // Very subtle sad downward tape sag over the tail
      osc.detune.linearRampToValueAtTime(p.detune - 4.5, start + dur);

      const g = this.ctx.createGain();
      g.gain.value = p.gain;
      osc.connect(g);
      g.connect(noteFilter);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    }

    // Soft felt piano hammer key-press thump
    if (this.noiseBuffer) {
      const hammer = this.ctx.createBufferSource();
      hammer.buffer = this.noiseBuffer;
      const hf = this.ctx.createBiquadFilter();
      hf.type = 'bandpass';
      hf.frequency.value = 420;
      hf.Q.value = 1.8;
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(velocity * 0.14, start);
      hg.gain.exponentialRampToValueAtTime(0.0001, start + 0.032);
      hammer.connect(hf);
      hf.connect(hg);
      hg.connect(this.toneFilter);
      hammer.start(start, Math.random() * 0.8, 0.04);
    }
  }

  /**
   * Fragile, distant music-box / glass chime soaked in dark hall reverb
   */
  private playHauntedBell(freq: number, start: number, amp: number, dur: number): void {
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(amp, start + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    // Feed directly into wet reverb for ghostly distance
    env.connect(this.reverbNode);

    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, start);
    osc1.detune.setValueAtTime((Math.random() - 0.5) * 14, start);

    // Subtle inharmonic music-box tine overtone
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2.756, start);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.22, start);
    g2.gain.exponentialRampToValueAtTime(0.001, start + dur * 0.35);

    osc1.connect(env);
    osc2.connect(g2);
    g2.connect(env);

    osc1.start(start);
    osc2.start(start);
    osc1.stop(start + dur + 0.04);
    osc2.stop(start + dur * 0.4);
  }

  /**
   * Distant eerie bowed violin sigh sliding down a semitone in the fog
   */
  private playEerieStringSigh(freq: number, start: number, dur: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, start);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.9438, start + dur); // haunting semitone slide down

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(1800, freq * 1.35);
    bp.Q.value = 3.6;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(0.028, start + dur * 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(bp);
    bp.connect(env);
    env.connect(this.reverbNode);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.droneOsc1.stop();
      this.droneOsc2.stop();
      this.droneLfo.stop();
      this.busGain.disconnect();
    } catch {
      // Ignore already-stopped nodes
    }
  }
}
