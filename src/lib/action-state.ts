// What a form action answers. `nonce` changes on every success so the form knows to start a new
// operation (a new idempotency key) instead of retrying the one that just went through.
// Shared by server actions and client forms, so it must stay free of server-only imports.
export interface ActionState {
  status: "idle" | "ok" | "error";
  message: string | null;
  nonce: number;
}

export const IDLE: ActionState = { status: "idle", message: null, nonce: 0 };
