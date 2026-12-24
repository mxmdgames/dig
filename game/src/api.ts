// Standalone save API — localStorage shim mirroring the original server
// actions (server/src/actions.ts) exactly:
//
//   loadSave({})          -> { state: string | null, updatedAt: string | null }
//                            ({ state: null, updatedAt: null } when no save)
//   saveGame({ state })   -> { ok: true }   (state: one JSON string,
//                            2..2,000,000 chars, as the server validated)
//   resetSave({})         -> { ok: true }   (deletes the save)
//
// The save is ONE JSON state string in a single slot. The slot is the
// localStorage key "breaking-ground-save" — the same key App.tsx already
// writes the identical state string to on every persist, so save
// continuity is preserved with no App.tsx changes. A companion key holds
// the ISO timestamp of the last saveGame write so loadSave can return a
// faithful `updatedAt` (App.tsx doesn't read it today, but the shape
// matches the server's).

export const SAVE_KEY = "breaking-ground-save";
const UPDATED_AT_KEY = "breaking-ground-save:updatedAt";
const MAX_STATE = 2_000_000;

export interface LoadSaveResponse {
  state: string | null;
  updatedAt: string | null;
}

export interface OkResponse {
  ok: true;
}

function readSlot(): LoadSaveResponse {
  try {
    const state = localStorage.getItem(SAVE_KEY);
    if (state === null) return { state: null, updatedAt: null };
    const updatedAt = localStorage.getItem(UPDATED_AT_KEY);
    return { state, updatedAt: updatedAt ?? null };
  } catch {
    // Storage unavailable (private mode etc.) — behave as "no save".
    return { state: null, updatedAt: null };
  }
}

export const api = {
  async loadSave(_args: Record<string, never>): Promise<LoadSaveResponse> {
    return readSlot();
  },

  async saveGame(args: { state: string }): Promise<OkResponse> {
    const { state } = args;
    if (typeof state !== "string" || state.length < 2 || state.length > MAX_STATE) {
      throw new Error(`saveGame: state must be a string of 2..${MAX_STATE} characters`);
    }
    try {
      localStorage.setItem(SAVE_KEY, state);
      localStorage.setItem(UPDATED_AT_KEY, new Date().toISOString());
    } catch {
      // Quota / private mode: the server action would have thrown too;
      // App.tsx swallows mutation errors (onError: () => {}).
      throw new Error("saveGame: localStorage write failed");
    }
    return { ok: true };
  },

  async resetSave(_args: Record<string, never>): Promise<OkResponse> {
    try {
      localStorage.removeItem(SAVE_KEY);
      localStorage.removeItem(UPDATED_AT_KEY);
    } catch {
      /* storage unavailable — nothing to delete */
    }
    return { ok: true };
  },
};
