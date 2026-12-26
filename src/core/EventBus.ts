import type { GameRole } from './GameConfig';

export interface GameEventMap {
  'role:changed': { role: GameRole };
  'pointer:locked': { locked: boolean };
  'aura:toggled': { enabled: boolean };
  'help:toggled': { visible: boolean };
  'pallet:preview_toggled': { id: string; state: 'up' | 'dropped' };
  'footstep': { role: GameRole; sprint: boolean; crouch: boolean; x: number; z: number };
  'noise:loud': { x: number; y: number; z: number; reason: string; killerOnly?: boolean };
}

type Listener<T> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<keyof GameEventMap, Set<Listener<never>>>();

  on<K extends keyof GameEventMap>(event: K, listener: Listener<GameEventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<never>);
    return () => {
      set?.delete(listener as Listener<never>);
    };
  }

  emit<K extends keyof GameEventMap>(event: K, payload: GameEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of set) {
      (listener as Listener<GameEventMap[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
