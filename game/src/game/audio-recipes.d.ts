// Types for the Breaking Ground audio pack (webaudio-recipes.js, copied verbatim).
export function initAudio(): void;
export function playDig(material?: string, tool?: string, opts?: { depth?: number; big?: boolean }): void;
export function playBrush(opts?: { onBone?: boolean; depth?: number }): void;
export function playPebbles(count?: number, material?: string, depth?: number): void;
export function playCollapse(size?: number, material?: string, depth?: number): void;
export function drillStart(material?: string): void;
export function drillStop(): void;
export function drillBattery(charge: number): void;
export function playDiscoveryCue(rarity?: string, depth?: number): void;
export function startAmbience(mode?: string, depth?: number): void;
export function stopAmbience(fade?: number): void;
