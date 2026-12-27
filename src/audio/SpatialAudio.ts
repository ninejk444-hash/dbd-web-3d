import type { GameRole } from '../core/GameConfig';
import { HorrorSoundtrack, type SoundtrackMood } from './HorrorSoundtrack';

export type { SoundtrackMood };

export interface AudioVec3 {
  x: number;
  y: number;
  z: number;
}

export interface HeartbeatVisualState {
  active: boolean;
  intensity: number; // 0..1 Terror Radius intensity
  pulse: number;     // 0..1 instantaneous lub-dub visual expansion wave
  shockwave: number; // 0..1 radial ring progress after each LUB peak
  bpm: number;       // current heart rate (52..162 BPM)
}

export interface AudioMixerSettings {
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
  ambienceVolume: number;
  muted: boolean;
}

export interface SpatialAudioFrameState {
  nearestGenDistance: number;
  nearestGenProgress?: number;
  nearestGenPos?: AudioVec3 | null;
  nearestGenRegressing?: boolean;
  terrorIntensity?: number;
  inChase?: boolean;
  openHatchDistance?: number;
  openHatchPos?: AudioVec3 | null;
  egcUrgency?: number;
  huntressLullabyDist?: number;
  huntressPos?: AudioVec3 | null;
}

/**
 * Phase 8 Upgraded 3D Spatial Horror Web Audio Engine
 * - Categorized Mixer Buses: Master -> DynamicsCompressor -> Destination
 *   with independent SFX, Music/Terror, and Ambience GainNodes.
 * - True 3D HRTF / Equal-Power Spatialization via AudioListener + PannerNodes:
 *   Generators (pitch & chug scale with repair progress), Open Hatch choir hum,
 *   The Huntress 45m Lullaby, Survivor Screams, Wraith Wailing Bell, Hillbilly Chainsaw,
 *   Footsteps, Pallet Slams, Bear Traps, and Generator Sparks/Explosions.
 */
export class SpatialAudio {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;

  // Continuous 3D-positioned Generators & Hatch loops
  private genOsc: OscillatorNode | null = null;
  private genSubOsc: OscillatorNode | null = null;
  private genFilter: BiquadFilterNode | null = null;
  private genChugLfo: OscillatorNode | null = null;
  private genHumGain: GainNode | null = null;
  private genPanner: PannerNode | null = null;

  private hatchHumGain: GainNode | null = null;
  private hatchPanner: PannerNode | null = null;
  private worldAmbienceGate: GainNode | null = null;
  private worldAmbienceActive = false;
  private soundtrack: HorrorSoundtrack | null = null;
  private soundtrackMood: SoundtrackMood = 'lobby';

  private initialized = false;
  private mixerSettings: AudioMixerSettings = {
    masterVolume: 0.8,
    sfxVolume: 0.9,
    musicVolume: 0.85,
    ambienceVolume: 0.8,
    muted: false,
  };

  private noiseBuffer: AudioBuffer | null = null;
  private creakTimer = 9;
  private heartbeatElapsed = 99;
  private heartbeatDubFired = false;
  private heartbeatState: HeartbeatVisualState = {
    active: false,
    intensity: 0,
    pulse: 0,
    shockwave: 1,
    bpm: 0,
  };
  private chaseBeatTimer = 0;
  private chaseStep = 0;
  private egcTickTimer = 0;
  private lullabyTimer = 0;
  private lullabyStep = 0;
  private chainsawPulseTimer = 0;
  private genSparkSoundTimer = 0;

  init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();

    // Soft master limiter so screams + explosions + chase music never clip
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -10;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = 0.16;

    this.masterGain = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.musicGain = this.ctx.createGain();
    this.ambienceGain = this.ctx.createGain();

    this.sfxGain.connect(this.masterGain);
    this.musicGain.connect(this.masterGain);
    this.ambienceGain.connect(this.masterGain);
    this.masterGain.connect(this.compressor);
    this.compressor.connect(this.ctx.destination);

    this.applyBusGainsImmediate();

    const sampleRate = this.ctx.sampleRate;
    this.noiseBuffer = this.ctx.createBuffer(1, sampleRate * 2, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    this.startHorrorAmbience();
    this.startGeneratorHumLoop();
    this.startHatchHumLoop();
    this.soundtrack = new HorrorSoundtrack(this.ctx, this.musicGain, this.noiseBuffer);
    this.soundtrack.setMood(this.soundtrackMood);
    this.initialized = true;
  }

  applyMixerSettings(settings: AudioMixerSettings): void {
    this.mixerSettings = { ...settings };
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.musicGain || !this.ambienceGain) return;
    const now = this.ctx.currentTime;
    const masterTarget = settings.muted ? 0 : settings.masterVolume * 0.85;
    this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(settings.sfxVolume, now, 0.04);
    this.musicGain.gain.setTargetAtTime(settings.musicVolume, now, 0.04);
    this.ambienceGain.gain.setTargetAtTime(settings.ambienceVolume, now, 0.04);
  }

  private applyBusGainsImmediate(): void {
    if (!this.masterGain || !this.sfxGain || !this.musicGain || !this.ambienceGain) return;
    this.masterGain.gain.value = this.mixerSettings.muted ? 0 : this.mixerSettings.masterVolume * 0.85;
    this.sfxGain.gain.value = this.mixerSettings.sfxVolume;
    this.musicGain.gain.value = this.mixerSettings.musicVolume;
    this.ambienceGain.gain.value = this.mixerSettings.ambienceVolume;
  }

  /**
   * Syncs Web Audio 3D Listener directly with Three.js Camera world position & orientation.
   */
  updateListener(pos: AudioVec3, forward: AudioVec3, up: AudioVec3): void {
    if (!this.initialized || !this.ctx) return;
    const listener = this.ctx.listener;
    const now = this.ctx.currentTime;

    if ('positionX' in listener && listener.positionX) {
      listener.positionX.setValueAtTime(pos.x, now);
      listener.positionY.setValueAtTime(pos.y, now);
      listener.positionZ.setValueAtTime(pos.z, now);
      listener.forwardX.setValueAtTime(forward.x, now);
      listener.forwardY.setValueAtTime(forward.y, now);
      listener.forwardZ.setValueAtTime(forward.z, now);
      listener.upX.setValueAtTime(up.x, now);
      listener.upY.setValueAtTime(up.y, now);
      listener.upZ.setValueAtTime(up.z, now);
    } else {
      const legacy = listener as unknown as {
        setPosition?: (x: number, y: number, z: number) => void;
        setOrientation?: (fx: number, fy: number, fz: number, ux: number, uy: number, uz: number) => void;
      };
      legacy.setPosition?.(pos.x, pos.y, pos.z);
      legacy.setOrientation?.(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
  }

  /**
   * Creates a 3D spatial PannerNode attached to a category bus when a world position is given,
   * or returns the bus directly for non-positional UI/player-centered sounds.
   */
  private createPanner(
    bus: GainNode,
    pos?: AudioVec3 | null,
    refDistance = 3.2,
    maxDistance = 38,
    rolloff = 1.15,
  ): AudioNode {
    if (!this.ctx || !pos) return bus;
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDistance;
    panner.maxDistance = maxDistance;
    panner.rolloffFactor = rolloff;
    this.setPannerPosition(panner, pos);
    panner.connect(bus);
    // Auto-disconnect transient one-shot HRTF PannerNodes so long trials never leak Web Audio nodes!
    window.setTimeout(() => {
      try {
        panner.disconnect();
      } catch {
        // Ignore if context already closed
      }
    }, 6500);
    return panner;
  }

  private setPannerPosition(panner: PannerNode, pos: AudioVec3): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if ('positionX' in panner && panner.positionX) {
      panner.positionX.setValueAtTime(pos.x, now);
      panner.positionY.setValueAtTime(pos.y, now);
      panner.positionZ.setValueAtTime(pos.z, now);
    } else {
      const legacy = panner as unknown as { setPosition?: (x: number, y: number, z: number) => void };
      legacy.setPosition?.(pos.x, pos.y, pos.z);
    }
  }

  private startHorrorAmbience(): void {
    if (!this.ctx || !this.ambienceGain || !this.noiseBuffer) return;

    this.worldAmbienceGate = this.ctx.createGain();
    this.worldAmbienceGate.gain.value = this.worldAmbienceActive ? 1 : 0;
    this.worldAmbienceGate.connect(this.ambienceGain);

    const wind = this.ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;

    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 250;
    windFilter.Q.value = 2.8;

    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.085;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 115;
    lfo.connect(lfoGain);
    lfoGain.connect(windFilter.frequency);
    lfo.start();

    const windGain = this.ctx.createGain();
    windGain.gain.value = 0.11;

    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.worldAmbienceGate);
    wind.start();

    // Subtle MacMillan Foundry sub-bass industrial dread drone
    const drone = this.ctx.createOscillator();
    drone.type = 'sine';
    drone.frequency.value = 44;
    const droneGain = this.ctx.createGain();
    droneGain.gain.value = 0.055;
    drone.connect(droneGain);
    droneGain.connect(this.worldAmbienceGate);
    drone.start();
  }

  setWorldAmbienceActive(active: boolean): void {
    this.worldAmbienceActive = active;
    if (!this.ctx || !this.worldAmbienceGate) return;
    this.worldAmbienceGate.gain.setTargetAtTime(active ? 1 : 0, this.ctx.currentTime, 0.15);
  }

  setSoundtrackMood(mood: SoundtrackMood): void {
    this.soundtrackMood = mood;
    if (!this.soundtrack) return;
    this.soundtrack.setMood(mood);
    if (mood !== 'trial_quiet') {
      this.soundtrack.setTerrorDucking(0, false);
    }
  }

  updateSoundtrack(dt: number): void {
    if (!this.initialized || !this.ctx || !this.soundtrack || this.mixerSettings.muted) return;
    this.soundtrack.update(dt);
  }

  /**
   * 3D-Positioned Mechanical Generator Engine Loop:
   * Dynamically scales pitch, piston chug LFO speed, filter brightness & volume with repair progress!
   */
  private startGeneratorHumLoop(): void {
    if (!this.ctx || !this.ambienceGain) return;

    this.genOsc = this.ctx.createOscillator();
    this.genOsc.type = 'sawtooth';
    this.genOsc.frequency.value = 46;

    this.genSubOsc = this.ctx.createOscillator();
    this.genSubOsc.type = 'triangle';
    this.genSubOsc.frequency.value = 28;

    this.genFilter = this.ctx.createBiquadFilter();
    this.genFilter.type = 'lowpass';
    this.genFilter.frequency.value = 150;
    this.genFilter.Q.value = 2.2;

    // Piston chugging amplitude modulation
    this.genChugLfo = this.ctx.createOscillator();
    this.genChugLfo.type = 'sine';
    this.genChugLfo.frequency.value = 3.2;
    const chugDepth = this.ctx.createGain();
    chugDepth.gain.value = 65;
    this.genChugLfo.connect(chugDepth);
    chugDepth.connect(this.genFilter.frequency);
    this.genChugLfo.start();

    this.genHumGain = this.ctx.createGain();
    this.genHumGain.gain.value = 0.0;

    this.genPanner = this.ctx.createPanner();
    this.genPanner.panningModel = 'HRTF';
    this.genPanner.distanceModel = 'inverse';
    this.genPanner.refDistance = 2.6;
    this.genPanner.maxDistance = 22;
    this.genPanner.rolloffFactor = 1.25;

    const subGain = this.ctx.createGain();
    subGain.gain.value = 0.55;

    this.genOsc.connect(this.genFilter);
    this.genSubOsc.connect(subGain);
    subGain.connect(this.genFilter);
    this.genFilter.connect(this.genHumGain);
    this.genHumGain.connect(this.genPanner);
    this.genPanner.connect(this.ambienceGain);

    this.genOsc.start();
    this.genSubOsc.start();
  }

  /**
   * Iconic Dead by Daylight eerie 3D Hatch humming choir/wind loop (directional within ~17m!)
   */
  private startHatchHumLoop(): void {
    if (!this.ctx || !this.ambienceGain) return;

    this.hatchHumGain = this.ctx.createGain();
    this.hatchHumGain.gain.value = 0.0;

    this.hatchPanner = this.ctx.createPanner();
    this.hatchPanner.panningModel = 'HRTF';
    this.hatchPanner.distanceModel = 'inverse';
    this.hatchPanner.refDistance = 2.4;
    this.hatchPanner.maxDistance = 20;
    this.hatchPanner.rolloffFactor = 1.2;

    this.hatchHumGain.connect(this.hatchPanner);
    this.hatchPanner.connect(this.ambienceGain);

    for (const freq of [146.8, 220.0, 293.66, 440.0]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 0.35 + freq * 0.0011;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 4.2;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      lfo.start();

      const voiceGain = this.ctx.createGain();
      voiceGain.gain.value = freq > 350 ? 0.14 : 0.28;
      osc.connect(voiceGain);
      voiceGain.connect(this.hatchHumGain);
      osc.start();
    }
  }

  silenceContinuousLoops(): void {
    this.heartbeatElapsed = 99;
    this.heartbeatDubFired = false;
    this.heartbeatState = { active: false, intensity: 0, pulse: 0, shockwave: 1, bpm: 0 };
    this.setWorldAmbienceActive(false);
    this.soundtrack?.setTerrorDucking(0, false);
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.genHumGain?.gain.setTargetAtTime(0, now, 0.08);
    this.hatchHumGain?.gain.setTargetAtTime(0, now, 0.08);
  }

  getHeartbeatState(): HeartbeatVisualState {
    return { ...this.heartbeatState };
  }

  /**
   * Deterministic Dead by Daylight LUB-DUB Heartbeat Clock.
   * Runs even if muted so the Visual Terror Radius heart & screen vignette ALWAYS beat smoothly,
   * and triggers authentic multi-layered Web Audio LUB & DUB beats on the exact same frame!
   */
  private stepHeartbeatClock(dt: number, terrorIntensity: number, canPlayAudio: boolean): void {
    const clamped = Math.max(0, Math.min(1, terrorIntensity));
    if (clamped <= 0.025) {
      this.heartbeatElapsed = 99;
      this.heartbeatDubFired = false;
      this.heartbeatState.active = false;
      this.heartbeatState.intensity = 0;
      this.heartbeatState.pulse = Math.max(0, this.heartbeatState.pulse - dt * 5.5);
      this.heartbeatState.shockwave = 1;
      this.heartbeatState.bpm = 0;
      return;
    }

    // Authentic DBD Terror Radius BPM curve: ~52 BPM at outer edge (32m) -> ~162 BPM in immediate danger/chase!
    const interval = Math.max(0.37, 1.15 - Math.pow(clamped, 0.85) * 0.78);
    const dubDelay = Math.max(0.125, Math.min(interval * 0.34, 0.24 - clamped * 0.1));

    this.heartbeatElapsed += dt;

    // Fire LUB at beat cycle start (or immediately on first entry into Terror Radius!)
    if (this.heartbeatElapsed >= interval) {
      this.heartbeatElapsed = this.heartbeatElapsed > interval * 2 ? 0 : this.heartbeatElapsed - interval;
      this.heartbeatDubFired = false;
      if (canPlayAudio) {
        this.playHeartbeatThump(clamped, true);
      }
    }

    // Fire DUB crisp secondary diastolic thump
    if (!this.heartbeatDubFired && this.heartbeatElapsed >= dubDelay) {
      this.heartbeatDubFired = true;
      if (canPlayAudio) {
        this.playHeartbeatThump(clamped, false);
      }
    }

    // Physiological double-beat LUB-DUB envelope for 100% synced Visual Heart & Vignette!
    const t = this.heartbeatElapsed;
    const lubCenter = 0.036;
    const lubSigma = t < lubCenter ? 0.02 : 0.078;
    const lubEnv = Math.exp(-Math.pow((t - lubCenter) / lubSigma, 2));

    const dubCenter = dubDelay + 0.03;
    const dubSigma = t < dubCenter ? 0.018 : 0.068;
    const dubEnv = 0.72 * Math.exp(-Math.pow((t - dubCenter) / dubSigma, 2));

    this.heartbeatState.active = true;
    this.heartbeatState.intensity = clamped;
    this.heartbeatState.pulse = Math.max(lubEnv, dubEnv);
    this.heartbeatState.shockwave = Math.min(1, t / Math.min(0.42, interval * 0.78));
    this.heartbeatState.bpm = Math.round(60 / interval);
  }

  /**
   * Main per-frame audio update. Accepts either legacy positional args OR rich SpatialAudioFrameState!
   */
  update(
    dt: number,
    nearestGenOrState: number | SpatialAudioFrameState,
    terrorIntensityArg = 0,
    inChaseArg = false,
    openHatchDistanceArg = 999,
    egcUrgencyArg = 0,
    huntressLullabyDistArg = 999,
  ): void {
    const st: SpatialAudioFrameState =
      typeof nearestGenOrState === 'number'
        ? {
            nearestGenDistance: nearestGenOrState,
            nearestGenProgress: 0.4,
            terrorIntensity: terrorIntensityArg,
            inChase: inChaseArg,
            openHatchDistance: openHatchDistanceArg,
            egcUrgency: egcUrgencyArg,
            huntressLullabyDist: huntressLullabyDistArg,
          }
        : nearestGenOrState;

    const terrorIntensity = st.terrorIntensity ?? 0;
    const canPlayAudio = this.initialized && this.ctx !== null && !this.mixerSettings.muted;

    // 4. Authentic Terror Radius Heartbeat (ALWAYS steps visual clock, fires audio when unmuted!)
    this.stepHeartbeatClock(dt, terrorIntensity, canPlayAudio);
    this.soundtrack?.setTerrorDucking(terrorIntensity, Boolean(st.inChase));

    if (!canPlayAudio || !this.ctx) return;
    if (this.chainsawPulseTimer > 0) this.chainsawPulseTimer = Math.max(0, this.chainsawPulseTimer - dt);
    if (this.genSparkSoundTimer > 0) this.genSparkSoundTimer = Math.max(0, this.genSparkSoundTimer - dt);

    const now = this.ctx.currentTime;
    const genDist = st.nearestGenDistance;
    const genProg = Math.max(0, Math.min(1, st.nearestGenProgress ?? 0.35));
    const inChase = Boolean(st.inChase);
    const openHatchDistance = st.openHatchDistance ?? 999;
    const egcUrgency = st.egcUrgency ?? 0;
    const huntressLullabyDist = st.huntressLullabyDist ?? 999;

    // 1. 3D Generator Engine Hum & Progress-Driven Piston Chug
    if (this.genHumGain && this.genOsc && this.genSubOsc && this.genFilter && this.genChugLfo) {
      if (st.nearestGenPos && this.genPanner) {
        this.setPannerPosition(this.genPanner, st.nearestGenPos);
      }
      const maxRange = 16;
      const prox = Math.max(0, 1 - genDist / maxRange);
      const activityFactor = 0.24 + genProg * 0.76;
      const targetVol = prox * prox * activityFactor * 0.14;
      this.genHumGain.gain.setTargetAtTime(targetVol, now, 0.1);
      this.genOsc.frequency.setTargetAtTime(42 + genProg * 36, now, 0.15);
      this.genSubOsc.frequency.setTargetAtTime(24 + genProg * 18, now, 0.15);
      this.genFilter.frequency.setTargetAtTime(115 + genProg * 280, now, 0.15);
      this.genChugLfo.frequency.setTargetAtTime(2.6 + genProg * 8.5, now, 0.15);

      if (st.nearestGenRegressing && genDist < 12 && this.genSparkSoundTimer <= 0) {
        this.genSparkSoundTimer = 0.9 + Math.random() * 0.9;
        this.playGeneratorSpark(st.nearestGenPos, 0.55);
      }
    }

    // 2. 3D Open Hatch Ethereal Choir Hum
    if (this.hatchHumGain) {
      if (st.openHatchPos && this.hatchPanner) {
        this.setPannerPosition(this.hatchPanner, st.openHatchPos);
      }
      const maxHatchRange = 17.5;
      const hProx = Math.max(0, 1 - openHatchDistance / maxHatchRange);
      const targetHatchVol = hProx * hProx * 0.24;
      this.hatchHumGain.gain.setTargetAtTime(targetHatchVol, now, 0.1);
    }

    // 3. Endgame Collapse final-countdown dread ticks (accelerates in last 35%)
    if (egcUrgency > 0.65) {
      this.egcTickTimer -= dt;
      if (this.egcTickTimer <= 0) {
        this.egcTickTimer = Math.max(0.3, 1.0 - (egcUrgency - 0.65) * 1.85);
        this.playEgcTick(egcUrgency);
      }
    } else {
      this.egcTickTimer = 0.2;
    }

    // 5. Layered Dynamic Chase Music (industrial bass + screeching horror violin accents!)
    if (inChase) {
      this.chaseBeatTimer -= dt;
      if (this.chaseBeatTimer <= 0) {
        this.chaseBeatTimer = 0.23;
        this.playChasePulse(this.chaseStep++);
      }
    } else {
      this.chaseBeatTimer = 0;
    }

    // 6. Authentic 3D-Positioned The Huntress 45m Haunting Lullaby!
    if (huntressLullabyDist < 45) {
      this.lullabyTimer -= dt;
      if (this.lullabyTimer <= 0) {
        // Authentic minor Russian Bayu-Bayushki lullaby contour
        const melody = [
          329.63, 392.0, 349.23, 329.63, 293.66, 329.63, 261.63, 0,
          293.66, 329.63, 349.23, 329.63, 293.66, 261.63, 246.94, 0,
        ];
        const freq = melody[this.lullabyStep % melody.length];
        this.lullabyStep++;
        this.lullabyTimer = freq === 0 ? 0.92 : 0.6;
        if (freq > 0) {
          const prox = Math.max(0.06, 1 - huntressLullabyDist / 45);
          this.playHuntressLullabyNote(freq, prox, st.huntressPos);
        }
      }
    } else {
      this.lullabyTimer = 0.4;
    }

    // 7. Occasional Distant Horror Creak in the Fog
    this.creakTimer -= dt;
    if (this.creakTimer <= 0) {
      this.creakTimer = 12 + Math.random() * 14;
      this.playDistantCreak();
    }
  }

  playTestSfx(): void {
    this.init();
    this.playWailingBell(true, 0.85);
  }

  playTestTerror(): void {
    this.init();
    this.playHeartbeatThump(0.86, true, 0);
    this.playHeartbeatThump(0.86, false, 0.16);
    this.playHeartbeatThump(0.86, true, 0.56);
    this.playHeartbeatThump(0.86, false, 0.72);
  }

  /**
   * Authentic multi-layered Dead by Daylight organic heartbeat thump:
   * - Deep thoracic sub-bass pitch drop (chest cavity resonance)
   * - Muffled lowpass/bandpass arterial blood-rush noise transient
   * - Close-range dread sub-harmonic saturation when Killer is dangerously close
   */
  private playHeartbeatThump(intensity: number, isLub: boolean, delaySec = 0): void {
    if (!this.ctx || !this.musicGain) return;
    const start = this.ctx.currentTime + delaySec;
    const baseVol = Math.min(0.62, 0.11 + Math.pow(intensity, 0.82) * 0.48);
    const amp = isLub ? baseVol : baseVol * 0.72;
    const dur = isLub ? 0.21 : 0.16;

    // Layer 1: Deep resonant chest sub-bass boom
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const fStart = isLub ? 78 + intensity * 16 : 64 + intensity * 12;
    const fEnd = isLub ? 25 : 29;
    osc.frequency.setValueAtTime(fStart, start);
    osc.frequency.exponentialRampToValueAtTime(fEnd, start + dur * 0.85);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.001, start);
    oscGain.gain.linearRampToValueAtTime(amp, start + 0.014);
    oscGain.gain.exponentialRampToValueAtTime(0.001, start + dur);

    osc.connect(oscGain);
    oscGain.connect(this.musicGain);
    osc.start(start);
    osc.stop(start + dur + 0.02);

    // Layer 2: Organic muffled valve/blood-rush thud (makes it sound like a real heart!)
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(isLub ? 115 + intensity * 45 : 140 + intensity * 40, start);
      filter.Q.value = 1.65;

      const nGain = this.ctx.createGain();
      const nAmp = amp * (isLub ? 0.44 : 0.34);
      nGain.gain.setValueAtTime(0.001, start);
      nGain.gain.linearRampToValueAtTime(nAmp, start + 0.012);
      nGain.gain.exponentialRampToValueAtTime(0.0008, start + (isLub ? 0.13 : 0.095));

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.musicGain);
      noise.start(start, Math.random() * 1.1, 0.16);
    }

    // Layer 3: Close-range high-adrenaline dread sub-harmonic pulse (<14m / Chase!)
    if (intensity > 0.42 && isLub) {
      const dreadAmt = (intensity - 0.42) / 0.58;
      const sub = this.ctx.createOscillator();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(52 + dreadAmt * 10, start);
      sub.frequency.exponentialRampToValueAtTime(26, start + 0.18);

      const subFilter = this.ctx.createBiquadFilter();
      subFilter.type = 'lowpass';
      subFilter.frequency.value = 110 + dreadAmt * 55;

      const sGain = this.ctx.createGain();
      sGain.gain.setValueAtTime(0.001, start);
      sGain.gain.linearRampToValueAtTime(amp * 0.42 * dreadAmt, start + 0.018);
      sGain.gain.exponentialRampToValueAtTime(0.0008, start + 0.19);

      sub.connect(subFilter);
      subFilter.connect(sGain);
      sGain.connect(this.musicGain);
      sub.start(start);
      sub.stop(start + 0.21);
    }
  }

  private playChasePulse(step: number): void {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const notes = [82.4, 87.3, 82.4, 98.0, 82.4, 87.3, 110.0, 92.5];
    const freq = notes[step % notes.length];
    const accent = step % 4 === 0;

    // Driving industrial chase bass
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, now);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(accent ? 560 : 290, now);
    filter.frequency.exponentialRampToValueAtTime(110, now + 0.2);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(accent ? 0.135 : 0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    osc.start(now);
    osc.stop(now + 0.22);

    // Dissonant DBD horror string screech accent every 8 steps!
    if (step % 8 === 0) {
      const screech = this.ctx.createOscillator();
      screech.type = 'sawtooth';
      screech.frequency.setValueAtTime(622.25, now);
      screech.frequency.exponentialRampToValueAtTime(587.33, now + 0.34);

      const sFilter = this.ctx.createBiquadFilter();
      sFilter.type = 'bandpass';
      sFilter.frequency.value = 1480;
      sFilter.Q.value = 4.2;

      const sGain = this.ctx.createGain();
      sGain.gain.setValueAtTime(0.001, now);
      sGain.gain.linearRampToValueAtTime(0.055, now + 0.04);
      sGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.36);

      screech.connect(sFilter);
      sFilter.connect(sGain);
      sGain.connect(this.musicGain);
      screech.start(now);
      screech.stop(now + 0.38);
    }
  }

  playFootstep(
    role: GameRole,
    sprint: boolean,
    crouch: boolean,
    attenuation = 1,
    worldPos?: AudioVec3 | null,
  ): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    if (attenuation <= 0.03) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 2.2, 22, 1.3);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = role === 'killer' ? 185 : sprint ? 640 : 440;
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    const scale = worldPos ? 1 : attenuation;
    const vol = (role === 'killer' ? 0.24 : crouch ? 0.04 : sprint ? 0.16 : 0.095) * scale;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (role === 'killer' ? 0.14 : 0.09));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now, Math.random() * 1.2, 0.15);

    if (role === 'killer') {
      const thud = this.ctx.createOscillator();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(86, now);
      thud.frequency.exponentialRampToValueAtTime(32, now + 0.12);
      const tGain = this.ctx.createGain();
      tGain.gain.setValueAtTime(0.22 * scale, now);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      thud.connect(tGain);
      tGain.connect(dest);
      thud.start(now);
      thud.stop(now + 0.14);
    }
  }

  playGeneratorSpark(worldPos?: AudioVec3 | null, intensity = 0.8): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 2.4, 20, 1.3);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 2600;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.16 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now, Math.random() * 1.0, 0.1);
  }

  playSkillCheckWarning(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.16);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playSkillCheckResult(result: 'great' | 'good' | 'miss'): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;

    if (result === 'miss') {
      this.playExplosion(1);
      return;
    }

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(result === 'great' ? 920 : 620, now);
    osc.frequency.exponentialRampToValueAtTime(result === 'great' ? 1420 : 790, now + 0.14);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playExplosion(attenuation = 1, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const vol = worldPos ? 0.92 : Math.max(0.1, Math.min(1, attenuation));
    const dest = this.createPanner(this.sfxGain, worldPos, 5.0, 52, 0.95);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1350, now);
    filter.frequency.exponentialRampToValueAtTime(85, now + 0.58);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.52 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now, 0, 0.62);

    // Metallic electric arc pop layered on top
    this.playGeneratorSpark(worldPos, vol);
  }

  playGeneratorComplete(worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 8.0, 68, 0.6);

    for (const [idx, freq] of [196, 261.6, 329.6, 392.0].entries()) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 720;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.13, now + idx * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      osc.start(now + idx * 0.045);
      osc.stop(now + 1.08);
    }
  }

  playWeaponSlash(hit: boolean, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 3.0, 28, 1.15);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(hit ? 960 : 1480, now);
    filter.frequency.exponentialRampToValueAtTime(210, now + 0.22);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(hit ? 0.44 : 0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now, 0, 0.25);

    if (hit) {
      const punch = this.ctx.createOscillator();
      punch.type = 'sine';
      punch.frequency.setValueAtTime(145, now);
      punch.frequency.exponentialRampToValueAtTime(36, now + 0.19);
      const pGain = this.ctx.createGain();
      pGain.gain.setValueAtTime(0.38, now);
      pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
      punch.connect(pGain);
      pGain.connect(dest);
      punch.start(now);
      punch.stop(now + 0.22);
    }
  }

  /**
   * Upgraded Multi-Formant 3D Survivor Scream (hit, trap, hook, sacrifice)!
   */
  playSurvivorScream(
    attenuation = 1,
    worldPos?: AudioVec3 | null,
    isHookScream = false,
  ): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const vol = worldPos ? 0.92 : Math.max(0.1, Math.min(1, attenuation));
    const dest = this.createPanner(this.sfxGain, worldPos, 6.0, 62, 0.85);
    const dur = isHookScream ? 0.92 : 0.56;
    const pitchJitter = 0.92 + Math.random() * 0.22;

    // Dual-oscillator vocal cords + dramatic fear vibrato
    const basePitch = (isHookScream ? 610 : 510) * pitchJitter;
    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(basePitch, now);
    osc1.frequency.exponentialRampToValueAtTime(basePitch * 0.62, now + dur);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(basePitch * 1.49, now);
    osc2.frequency.exponentialRampToValueAtTime(basePitch * 0.92, now + dur);

    const vib = this.ctx.createOscillator();
    vib.frequency.value = 11.5;
    const vibGain = this.ctx.createGain();
    vibGain.gain.value = 18;
    vib.connect(vibGain);
    vibGain.connect(osc1.frequency);
    vib.start(now);
    vib.stop(now + dur + 0.04);

    // Vocal tract formant filters (F1 ~980Hz, F2 ~2250Hz)
    const f1 = this.ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.value = 980;
    f1.Q.value = 3.2;

    const f2 = this.ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.value = 2200;
    f2.Q.value = 4.0;

    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.001, now);
    g1.gain.linearRampToValueAtTime(0.22 * vol, now + 0.045);
    g1.gain.exponentialRampToValueAtTime(0.001, now + dur);

    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.001, now);
    g2.gain.linearRampToValueAtTime(0.11 * vol, now + 0.055);
    g2.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.9);

    osc1.connect(f1);
    osc2.connect(f1);
    f1.connect(g1);
    g1.connect(dest);

    osc1.connect(f2);
    f2.connect(g2);
    g2.connect(dest);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + dur + 0.04);
    osc2.stop(now + dur + 0.04);

    // Airy vocal breath rasp
    if (this.noiseBuffer) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const nFilter = this.ctx.createBiquadFilter();
      nFilter.type = 'bandpass';
      nFilter.frequency.value = 1850;
      nFilter.Q.value = 2.4;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.09 * vol, now + 0.04);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.85);
      nSrc.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(dest);
      nSrc.start(now, Math.random() * 0.6, dur);
    }
  }

  playPalletSlam(stun = false, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 4.0, 36, 1.05);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(stun ? 1150 : 780, now);
    filter.frequency.exponentialRampToValueAtTime(95, now + 0.35);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(stun ? 0.56 : 0.42, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.37);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now, 0, 0.39);

    if (stun) {
      const groan = this.ctx.createOscillator();
      groan.type = 'sawtooth';
      groan.frequency.setValueAtTime(148, now + 0.05);
      groan.frequency.exponentialRampToValueAtTime(70, now + 0.54);
      const gFilter = this.ctx.createBiquadFilter();
      gFilter.type = 'lowpass';
      gFilter.frequency.value = 460;
      const gGain = this.ctx.createGain();
      gGain.gain.setValueAtTime(0.26, now + 0.05);
      gGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
      groan.connect(gFilter);
      gFilter.connect(gGain);
      gGain.connect(dest);
      groan.start(now + 0.05);
      groan.stop(now + 0.58);
    }
  }

  playVaultScuff(fast: boolean, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 2.8, 26, 1.2);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = fast ? 880 : 480;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(fast ? 0.26 : 0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now, 0, 0.24);
  }

  playLoudNoisePing(worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 10, 80, 0.55);
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.32);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.35);
  }

  playExitGatePowered(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.linearRampToValueAtTime(220, now + 0.6);
    osc.frequency.linearRampToValueAtTime(155, now + 1.4);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 540;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.25, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 1.5);
  }

  playEndgameCollapseStart(): void {
    if (!this.initialized || !this.ctx || !this.musicGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    for (const [freq, delay] of [[98, 0], [73.4, 0.06], [146.8, 0.12]] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now + delay);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + delay + 2.2);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now + delay);
      gain.gain.linearRampToValueAtTime(0.2, now + delay + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 2.3);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);
      osc.start(now + delay);
      osc.stop(now + delay + 2.35);
    }
  }

  playEntitySacrificeRoar(worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 7.0, 65, 0.75);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(82, now + 1.65);
    filter.Q.value = 1.9;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.7);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now, 0, 1.75);

    // Chitinous spider-claw scraping screech
    const claw = this.ctx.createOscillator();
    claw.type = 'sawtooth';
    claw.frequency.setValueAtTime(310, now);
    claw.frequency.exponentialRampToValueAtTime(92, now + 1.1);
    const cGain = this.ctx.createGain();
    cGain.gain.setValueAtTime(0.16, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
    claw.connect(cGain);
    cGain.connect(dest);
    claw.start(now);
    claw.stop(now + 1.18);
  }

  playHatchSpawn(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(330, now + 0.65);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.72);
  }

  playHatchSlamClose(worldPos?: AudioVec3 | null): void {
    this.playExplosion(0.85, worldPos);
  }

  playSelfUnhookSuccess(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    for (const [idx, freq] of [330, 440, 587].entries()) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.18, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.35);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.36);
    }
  }

  playFlashlightBlind(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1420, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.65);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.72);
  }

  playDeadHardShield(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.22);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.26, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  playSprintBurstWhoosh(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1250, now + 0.26);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now, 0, 0.32);
  }

  playChestOpen(): void {
    this.playSelfUnhookSuccess();
  }

  playHookSabotage(worldPos?: AudioVec3 | null): void {
    this.playPalletSlam(false, worldPos);
  }

  // ===== PHASE 6 + PHASE 8 SPATIAL UPGRADE: SIGNATURE AUDIO FOR ALL 4 KILLERS =====

  /**
   * 3D Directional Haunting Vocal Lullaby for The Huntress (audible up to 45m!)
   */
  private playHuntressLullabyNote(freq: number, proximity: number, worldPos?: AudioVec3 | null): void {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.musicGain, worldPos, 7.0, 50, 0.72);

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    // Subtle vocal overtone (2nd harmonic soft hum)
    const harmonic = this.ctx.createOscillator();
    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(freq * 2, now);

    // Haunting human vibrato
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 5.1;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 4.6;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    lfoGain.connect(harmonic.frequency);
    lfo.start(now);
    lfo.stop(now + 0.62);

    const formant = this.ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.value = freq * 1.45;
    formant.Q.value = 2.4;

    const gain = this.ctx.createGain();
    const vol = worldPos
      ? Math.min(0.24, 0.08 + proximity * 0.16)
      : Math.min(0.18, 0.025 + proximity * proximity * 0.155);
    gain.gain.setValueAtTime(0.0008, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.59);

    const hGain = this.ctx.createGain();
    hGain.gain.value = 0.22;

    osc.connect(formant);
    harmonic.connect(hGain);
    hGain.connect(formant);
    formant.connect(gain);
    gain.connect(dest);

    osc.start(now);
    harmonic.start(now);
    osc.stop(now + 0.61);
    harmonic.stop(now + 0.61);
  }

  playBearTrapSet(attenuation = 1, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 3.0, 26, 1.2);
    const vol = worldPos ? 1 : attenuation;
    for (const [offset, freq] of [[0, 420], [0.09, 680]] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.55, now + offset + 0.07);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.14 * vol, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.08);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now + offset);
      osc.stop(now + offset + 0.09);
    }
  }

  playBearTrapSnap(attenuation = 1, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 5.5, 48, 0.9);
    const vol = worldPos ? 0.95 : Math.max(0.15, Math.min(1, attenuation));

    for (const freq of [780, 1140, 310]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.48, now + 0.28);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.24 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.32);
    }

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.38 * vol, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(dest);
    src.start(now, 0, 0.24);
  }

  /**
   * Upgraded The Wraith Wailing Bell: Authentic Inharmonic Bronze Partials + Spectral Shimmer + 3D Panner!
   */
  playWailingBell(uncloaking: boolean, attenuation = 1, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 6.0, 46, 0.88);
    const vol = worldPos ? 0.95 : Math.max(0.14, Math.min(1, attenuation));
    const fundamental = uncloaking ? 252 : 196;
    const ratios = [1.0, 2.0, 2.756, 4.07];
    const gains = [0.28, 0.14, 0.1, 0.06];

    // Iconic haunting hollow double-dong!
    for (const strikeOffset of [0, 0.38]) {
      ratios.forEach((ratio, idx) => {
        if (!this.ctx) return;
        const freq = fundamental * ratio;
        const osc = this.ctx.createOscillator();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now + strikeOffset);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.965, now + strikeOffset + 1.35);

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(gains[idx] * vol, now + strikeOffset);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + strikeOffset + (idx === 0 ? 1.45 : 1.0));
        osc.connect(gain);
        gain.connect(dest);
        osc.start(now + strikeOffset);
        osc.stop(now + strikeOffset + 1.48);
      });
    }

    // Spectral shadow whoosh tail
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(uncloaking ? 380 : 920, now);
      filter.frequency.exponentialRampToValueAtTime(uncloaking ? 1100 : 280, now + 0.85);
      filter.Q.value = 2.4;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.14 * vol, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(dest);
      src.start(now, 0, 0.92);
    }
  }

  playHatchetWindupReady(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046, now);
    osc.frequency.exponentialRampToValueAtTime(1568, now + 0.14);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playHatchetThrow(attenuation = 1, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 3.5, 32, 1.15);
    const vol = worldPos ? 0.95 : attenuation;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.22);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.32 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now, 0, 0.25);
  }

  playHatchetHit(flesh: boolean, attenuation = 1, worldPos?: AudioVec3 | null): void {
    if (flesh) {
      this.playWeaponSlash(true, worldPos);
    } else {
      this.playBearTrapSet(attenuation * 0.85, worldPos);
    }
  }

  /**
   * Upgraded The Hillbilly 2-Stroke Chainsaw Roar + Metallic Chain Whine (3D Positioned!)
   */
  playChainsawPulse(
    intensity: number,
    overdrive = false,
    attenuation = 1,
    worldPos?: AudioVec3 | null,
  ): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    if (this.chainsawPulseTimer > 0) return;
    this.chainsawPulseTimer = 0.085;

    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 5.5, 48, 0.9);
    const scale = worldPos ? 0.92 : Math.max(0.08, Math.min(1, attenuation));
    const vol = scale * (0.14 + intensity * 0.17);

    // 1. Aggressive 2-stroke engine sputter sawtooth
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    const baseHz = (overdrive ? 112 : 76) + intensity * (overdrive ? 105 : 74);
    osc.frequency.setValueAtTime(baseHz, now);
    osc.frequency.linearRampToValueAtTime(baseHz * 1.14, now + 0.08);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = overdrive ? 760 : 490;
    filter.Q.value = 1.7;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.1);

    // 2. High-pitched metallic chain-teeth whine on Sprint / Overdrive
    if (intensity > 0.45) {
      const whine = this.ctx.createOscillator();
      whine.type = 'square';
      whine.frequency.setValueAtTime((overdrive ? 440 : 320) + intensity * 180, now);
      const wFilter = this.ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.value = overdrive ? 1850 : 1280;
      wFilter.Q.value = 3.0;
      const wGain = this.ctx.createGain();
      wGain.gain.setValueAtTime(vol * 0.32, now);
      wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      whine.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(dest);
      whine.start(now);
      whine.stop(now + 0.095);
    }
  }

  playChainsawBump(worldPos?: AudioVec3 | null): void {
    this.playPalletSlam(true, worldPos);
  }

  playOverdriveActivate(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(540, now + 0.45);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1280;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  // ===== PHASE 7: BLOODWEB AUDIO =====
  playBloodwebPurchase(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    for (const [offset, freq] of [[0, 220], [0.07, 330]] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.25, now + offset + 0.22);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.18, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.24);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.25);
    }
  }

  playBloodwebEntityConsume(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(130, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.55);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.6);
  }

  private lastUiHoverAt = 0;

  /**
   * Authentic Dead by Daylight eerie metallic brush / whisper UI hover SFX
   */
  playUiHover(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastUiHoverAt < 55) return;
    this.lastUiHoverAt = nowMs;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450 + Math.random() * 280, now);
    bp.frequency.exponentialRampToValueAtTime(620, now + 0.075);
    bp.Q.value = 4.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now, Math.random() * 1.4, 0.09);
  }

  /**
   * Heavy industrial iron clunk + distant dread sub-thud for DBD UI selections
   */
  playUiClick(heavy = false): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;

    // Sub-bass dread thump
    const sub = this.ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(heavy ? 112 : 148, now);
    sub.frequency.exponentialRampToValueAtTime(heavy ? 32 : 52, now + (heavy ? 0.28 : 0.12));

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(heavy ? 0.24 : 0.12, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.3 : 0.14));

    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + (heavy ? 0.32 : 0.15));

    // Metallic scratch transient
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(heavy ? 880 : 1650, now);
      filt.Q.value = heavy ? 2.4 : 3.5;

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(heavy ? 0.14 : 0.065, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.18 : 0.07));

      n.connect(filt);
      filt.connect(ng);
      ng.connect(this.sfxGain);
      n.start(now, Math.random() * 1.2, heavy ? 0.2 : 0.08);
    }
  }

  playBloodwebLevelUp(): void {
    this.playSelfUnhookSuccess();
  }

  /**
   * Visceral Dead by Daylight Hook Impale: heavy iron chain clang + flesh pierce + deep dread thump!
   */
  playHookImpale(worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 6, 65, 0.75);

    // 1. Deep metallic gallows dread boom
    const boom = this.ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(118, now);
    boom.frequency.exponentialRampToValueAtTime(34, now + 0.36);
    const bGain = this.ctx.createGain();
    bGain.gain.setValueAtTime(0.46, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    boom.connect(bGain);
    bGain.connect(dest);
    boom.start(now);
    boom.stop(now + 0.4);

    // 2. Iron chain rattle (3 staggered metallic pings)
    for (let i = 0; i < 3; i++) {
      const t = now + 0.03 + i * 0.055;
      const clink = this.ctx.createOscillator();
      clink.type = 'triangle';
      clink.frequency.setValueAtTime(1180 + i * 240, t);
      clink.frequency.exponentialRampToValueAtTime(640, t + 0.14);
      const cGain = this.ctx.createGain();
      cGain.gain.setValueAtTime(0.14 - i * 0.03, t);
      cGain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      clink.connect(cGain);
      cGain.connect(dest);
      clink.start(t);
      clink.stop(t + 0.16);
    }

    // 3. Visceral wet impale crunch
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(620, now);
      f.frequency.exponentialRampToValueAtTime(220, now + 0.18);
      f.Q.value = 1.8;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.32, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      n.connect(f);
      f.connect(ng);
      ng.connect(dest);
      n.start(now, Math.random() * 0.8, 0.22);
    }
  }

  /**
   * Iron hook chain rattle & relief lift sound when Survivor is Unhooked!
   */
  playUnhookLift(worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 5, 50, 0.85);

    for (const [offset, freq] of [
      [0, 880],
      [0.06, 1320],
      [0.14, 520],
    ] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + offset + 0.14);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.16, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.16);
      osc.connect(g);
      g.connect(dest);
      osc.start(now + offset);
      osc.stop(now + offset + 0.17);
    }
  }

  /**
   * Bone-chilling Entity Summon boom + descending spider-claw metallic screech on Hook Stage 2!
   */
  playEntityStage2Summon(worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 8, 70, 0.7);

    // Abyssal sky rumble
    const sub = this.ctx.createOscillator();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(74, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.95);
    const subF = this.ctx.createBiquadFilter();
    subF.type = 'lowpass';
    subF.frequency.value = 180;
    const subG = this.ctx.createGain();
    subG.gain.setValueAtTime(0.001, now);
    subG.gain.linearRampToValueAtTime(0.38, now + 0.08);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
    sub.connect(subF);
    subF.connect(subG);
    subG.connect(dest);
    sub.start(now);
    sub.stop(now + 1.05);

    // Chitinous descending claw screech
    const screech = this.ctx.createOscillator();
    screech.type = 'sawtooth';
    screech.frequency.setValueAtTime(940, now + 0.06);
    screech.frequency.exponentialRampToValueAtTime(340, now + 0.72);
    const sF = this.ctx.createBiquadFilter();
    sF.type = 'bandpass';
    sF.frequency.value = 1280;
    sF.Q.value = 4.5;
    const sG = this.ctx.createGain();
    sG.gain.setValueAtTime(0.001, now + 0.06);
    sG.gain.linearRampToValueAtTime(0.18, now + 0.16);
    sG.gain.exponentialRampToValueAtTime(0.001, now + 0.76);
    screech.connect(sF);
    sF.connect(sG);
    sG.connect(dest);
    screech.start(now + 0.06);
    screech.stop(now + 0.8);
  }

  /**
   * Sharp Entity Spider Claw downward stab when missing a Stage 2 Struggle Skill Check!
   */
  playEntityClawStab(worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 5, 42, 0.9);

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.24);
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 780;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(filt);
    filt.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  /**
   * Metallic chain strain when attempting a 4% Self-Unhook escape in Stage 1!
   */
  playHookAttemptStrain(failed = false, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 4, 32, 1.0);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(failed ? 260 : 520, now);
    osc.frequency.exponentialRampToValueAtTime(failed ? 110 : 740, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(failed ? 0.24 : 0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  private playEgcTick(urgency: number): void {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110 + urgency * 70, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.15 + urgency * 0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  isMuted(): boolean {
    return this.mixerSettings.muted;
  }

  playRoleSwitchChime(role: GameRole): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = role === 'killer' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(role === 'killer' ? 110 : 280, now);
    osc.frequency.exponentialRampToValueAtTime(role === 'killer' ? 62 : 210, now + 0.42);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = role === 'killer' ? 380 : 900;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.46);
  }

  /**
   * The Pale Matron (Nurse): Eerie rising breathy inhale / ghostly warning whistle while charging Blink
   */
  playNurseBlinkCharge(chargeFrac: number, attenuation = 1, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.max(0.08, Math.min(1, attenuation));
    const dest = this.createPanner(this.sfxGain, worldPos, 4.0, 38, 0.9);

    // Filtered rushing breath noise rising in pitch with chargeFrac
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420 + chargeFrac * 920, now);
    bp.frequency.exponentialRampToValueAtTime(560 + chargeFrac * 1150, now + 0.2);
    bp.Q.value = 5.5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime((0.14 + chargeFrac * 0.14) * vol, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(now, Math.random() * 0.6, 0.23);

    // Haunting hollow spectral whistle overtone
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540 + chargeFrac * 520, now);
    osc.frequency.exponentialRampToValueAtTime(620 + chargeFrac * 640, now + 0.2);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime((0.07 + chargeFrac * 0.08) * vol, now + 0.06);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    osc.connect(og);
    og.connect(dest);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  /**
   * The Pale Matron (Nurse): Chilling banshee shriek + dimensional whoosh on Blink teleport!
   */
  playNurseBlinkWarp(isChain = false, attenuation = 1, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.max(0.12, Math.min(1, attenuation));
    const dest = this.createPanner(this.sfxGain, worldPos, 6.0, 46, 0.78);

    // 1. Banshee dual-formant shriek
    const base = isChain ? 980 : 820;
    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(base, now);
    osc1.frequency.exponentialRampToValueAtTime(base * 1.38, now + 0.11);
    osc1.frequency.exponentialRampToValueAtTime(base * 0.44, now + 0.56);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(base * 1.49, now);
    osc2.frequency.exponentialRampToValueAtTime(base * 0.62, now + 0.54);

    const f1 = this.ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(1450, now);
    f1.frequency.exponentialRampToValueAtTime(640, now + 0.55);
    f1.Q.value = 3.2;

    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.001, now);
    g1.gain.linearRampToValueAtTime(0.24 * vol, now + 0.045);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

    osc1.connect(f1);
    osc2.connect(f1);
    f1.connect(g1);
    g1.connect(dest);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.6);
    osc2.stop(now + 0.6);

    // 2. Dimensional air-tear whoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(2200, now);
    lp.frequency.exponentialRampToValueAtTime(220, now + 0.36);
    lp.Q.value = 1.6;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.34 * vol, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(dest);
    src.start(now, 0, 0.4);
  }

  /**
   * The Pale Matron (Nurse): Exhausted hollow choking sigh/gasp during post-Blink Fatigue!
   */
  playNurseFatigue(attenuation = 1, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.max(0.1, Math.min(1, attenuation));
    const dest = this.createPanner(this.sfxGain, worldPos, 3.0, 26, 1.0);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(680, now);
    bp.frequency.exponentialRampToValueAtTime(240, now + 0.72);
    bp.Q.value = 3.8;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24 * vol, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(now, 0.1, 0.78);

    const groan = this.ctx.createOscillator();
    groan.type = 'triangle';
    groan.frequency.setValueAtTime(290, now);
    groan.frequency.exponentialRampToValueAtTime(145, now + 0.65);
    const gg = this.ctx.createGain();
    gg.gain.setValueAtTime(0.09 * vol, now);
    gg.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    groan.connect(gg);
    gg.connect(dest);
    groan.start(now);
    groan.stop(now + 0.7);
  }

  /**
   * Authentic Dead by Daylight Locker Metallic Door Foley:
   * - slow: quiet rusty hinge creak + gentle latch click (audible close range only)
   * - fast: explosive steel cabinet bang + double-door rattle echo (loud!)
   * - killer_open: heavy aggressive yank wide open + metallic clank
   * - rattle: double knock when bumping into an already-occupied locker
   */
  playLockerDoor(
    mode: 'slow' | 'fast' | 'killer_open' | 'rattle',
    worldPos?: AudioVec3 | null,
  ): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;

    if (mode === 'slow') {
      const dest = this.createPanner(this.sfxGain, worldPos, 2.2, 13, 1.3);
      // Rusty steel hinge creak (subtle eerie sweep)
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(510, now + 0.18);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.44);

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(760, now);
      bp.Q.value = 8.5;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.065, now + 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
      osc.connect(bp);
      bp.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.48);

      // Soft latch click
      const click = this.ctx.createOscillator();
      click.type = 'triangle';
      click.frequency.setValueAtTime(1100, now + 0.42);
      click.frequency.exponentialRampToValueAtTime(260, now + 0.48);
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.001, now + 0.42);
      cg.gain.linearRampToValueAtTime(0.075, now + 0.43);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.49);
      click.connect(cg);
      cg.connect(dest);
      click.start(now + 0.42);
      click.stop(now + 0.5);
      return;
    }

    if (mode === 'rattle') {
      const dest = this.createPanner(this.sfxGain, worldPos, 2.5, 16, 1.2);
      for (const offset of [0, 0.12]) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 620 + offset * 900;
        bp.Q.value = 3.2;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.18, now + offset);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.1);
        src.connect(bp);
        bp.connect(g);
        g.connect(dest);
        src.start(now + offset, 0, 0.11);
      }
      return;
    }

    // Fast Slam OR Killer Heavy Yank Open
    const isSlam = mode === 'fast';
    const dest = this.createPanner(this.sfxGain, worldPos, 4.5, isSlam ? 42 : 30, 0.9);
    // 1. Hollow cabinet metallic punch
    const thud = this.ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(isSlam ? 175 : 140, now);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.24);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(isSlam ? 0.52 : 0.36, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    thud.connect(tg);
    tg.connect(dest);
    thud.start(now);
    thud.stop(now + 0.3);

    // 2. Sheet-metal ring clang
    const clang = this.ctx.createOscillator();
    clang.type = 'square';
    clang.frequency.setValueAtTime(isSlam ? 520 : 410, now);
    clang.frequency.exponentialRampToValueAtTime(215, now + 0.22);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 840;
    bp.Q.value = 4.2;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(isSlam ? 0.22 : 0.15, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    clang.connect(bp);
    bp.connect(cg);
    cg.connect(dest);
    clang.start(now);
    clang.stop(now + 0.26);

    // 3. Sharp metallic burst noise + secondary rebound clatter
    for (const delay of isSlam ? [0, 0.28] : [0, 0.14]) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const nbp = this.ctx.createBiquadFilter();
      nbp.type = 'bandpass';
      nbp.frequency.value = delay === 0 ? 1150 : 720;
      nbp.Q.value = 2.0;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(delay === 0 ? (isSlam ? 0.36 : 0.25) : 0.16, now + delay);
      ng.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.18);
      src.connect(nbp);
      nbp.connect(ng);
      ng.connect(dest);
      src.start(now + delay, 0, 0.2);
    }
  }

  /**
   * Authentic Dead by Daylight AFK Stillness Crow raspy caw + wing flutter!
   */
  playStillnessCrow(crowCount = 1, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const dest = this.createPanner(this.sfxGain, worldPos, 4.0, 34, 1.0);
    const caws = Math.max(1, Math.min(2, crowCount >= 3 ? 2 : 1));

    for (let i = 0; i < caws; i++) {
      const t0 = now + i * 0.26;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(760 + i * 65, t0);
      osc.frequency.linearRampToValueAtTime(910 + i * 40, t0 + 0.06);
      osc.frequency.exponentialRampToValueAtTime(490, t0 + 0.22);

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1420, t0);
      bp.Q.value = 3.8;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.23);

      osc.connect(bp);
      bp.connect(g);
      g.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.24);
    }
  }

  /**
   * Faint muffled injured breathing audible only when Killer stands right next to an occupied locker (<4.5m).
   */
  playMuffledBreath(attenuation = 0.5, worldPos?: AudioVec3 | null): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.mixerSettings.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.max(0.05, Math.min(1, attenuation));
    const dest = this.createPanner(this.sfxGain, worldPos, 1.2, 6.5, 1.8);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(340, now);
    lp.Q.value = 3.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.08 * vol, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

    src.connect(lp);
    lp.connect(g);
    g.connect(dest);
    src.start(now, 0.2, 0.55);
  }

  private playDistantCreak(): void {
    if (!this.ctx || !this.ambienceGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(185 + Math.random() * 90, now);
    osc.frequency.linearRampToValueAtTime(125 + Math.random() * 40, now + 0.9);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 420;
    filter.Q.value = 6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.028, now + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.95);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambienceGain);
    osc.start(now);
    osc.stop(now + 1.0);
  }

  setMuted(muted: boolean): void {
    this.mixerSettings.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.mixerSettings.masterVolume * 0.85,
        this.ctx.currentTime,
        0.05,
      );
    }
  }

  dispose(): void {
    this.soundtrack?.dispose();
    this.soundtrack = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
    this.masterGain = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.ambienceGain = null;
    this.worldAmbienceGate = null;
    this.compressor = null;
    this.genOsc = null;
    this.genSubOsc = null;
    this.genFilter = null;
    this.genChugLfo = null;
    this.genHumGain = null;
    this.genPanner = null;
    this.hatchHumGain = null;
    this.hatchPanner = null;
    this.noiseBuffer = null;
  }
}
