// Dr. June Marlowe — recorded voice lines (voice pack v1, one mp3 per mentor
// beat, single consistent voice). Playback is keyed by the same trigger ids
// the dialogue system uses. If a beat has no recorded file, the beat simply
// shows as text-only — playback never blocks or breaks the dialogue.
import welcome from "../assets/voice/welcome.mp3";
import layerTopsoil from "../assets/voice/layer-topsoil.mp3";
import layerSediment from "../assets/voice/layer-sediment.mp3";
import layerSandstone from "../assets/voice/layer-sandstone.mp3";
import layerShale from "../assets/voice/layer-shale.mp3";
import layerLimestone from "../assets/voice/layer-limestone.mp3";
import layerDeepDeposits from "../assets/voice/layer-deep-deposits.mp3";
import firstBoneStrike from "../assets/voice/first-bone-strike.mp3";
import firstExtract from "../assets/voice/first-extract.mp3";
import findMineral from "../assets/voice/find-mineral.mp3";
import findMoldCast from "../assets/voice/find-mold-cast.mp3";
import findFault from "../assets/voice/find-fault.mp3";
import findDike from "../assets/voice/find-dike.mp3";
import findVein from "../assets/voice/find-vein.mp3";
import identifyTrex from "../assets/voice/identify-tyrannosaurus-rex.mp3";
import identifyTriceratops from "../assets/voice/identify-triceratops.mp3";
import identifyStegosaurus from "../assets/voice/identify-stegosaurus.mp3";
import identifyVelociraptor from "../assets/voice/identify-velociraptor.mp3";
import identifyBrachiosaurus from "../assets/voice/identify-brachiosaurus.mp3";
import identifyAnkylosaurus from "../assets/voice/identify-ankylosaurus.mp3";
import completeTrex from "../assets/voice/complete-skeleton-tyrannosaurus-rex.mp3";

const BY_TRIGGER: Record<string, string> = {
  "welcome": welcome,
  "enter_layer:topsoil": layerTopsoil,
  "enter_layer:sediment": layerSediment,
  "enter_layer:sandstone": layerSandstone,
  "enter_layer:shale": layerShale,
  "enter_layer:limestone": layerLimestone,
  "enter_layer:deep deposits": layerDeepDeposits,
  "first_bone_strike": firstBoneStrike,
  "first_extract": firstExtract,
  "find_mineral": findMineral,
  "find_mold_cast": findMoldCast,
  "find_fault": findFault,
  "find_dike": findDike,
  "find_vein": findVein,
  "identify:tyrannosaurus-rex": identifyTrex,
  "identify:triceratops": identifyTriceratops,
  "identify:stegosaurus": identifyStegosaurus,
  "identify:velociraptor": identifyVelociraptor,
  "identify:brachiosaurus": identifyBrachiosaurus,
  "identify:ankylosaurus": identifyAnkylosaurus,
  "complete_skeleton:tyrannosaurus-rex": completeTrex,
};

export function hasVoice(trigger: string): boolean {
  return trigger in BY_TRIGGER;
}

class VoicePlayer {
  private audio: HTMLAudioElement | null = null;
  private currentTrigger: string | null = null;
  muted = false;
  volume = 1;

  play(trigger: string) {
    const src = BY_TRIGGER[trigger];
    if (!src) return; // no recording for this beat -> text-only fallback
    if (this.currentTrigger === trigger && this.audio && !this.audio.paused) return;
    this.stop();
    if (this.muted) return;
    try {
      const a = new Audio(src);
      a.volume = this.volume;
      this.audio = a;
      this.currentTrigger = trigger;
      void a.play().catch(() => { /* autoplay policy: subtitles still show */ });
    } catch { /* audio unavailable */ }
  }

  stop() {
    if (this.audio) {
      try { this.audio.pause(); this.audio.currentTime = 0; } catch { /* noop */ }
      this.audio = null;
    }
    this.currentTrigger = null;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (m) this.stop();
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.audio) this.audio.volume = v;
  }
}

export const voice = new VoicePlayer();
