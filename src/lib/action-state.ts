// What a form action answers. `nonce` changes on every success so the form knows to start a new
// operation (a new idempotency key) instead of retrying the one that just went through.
// Shared by server actions and client forms, so it must stay free of server-only imports.
export interface ActionState {
  status: "idle" | "ok" | "error";
  message: string | null;
  nonce: number;
}

export const IDLE: ActionState = { status: "idle", message: null, nonce: 0 };

// The operation a form is on: the idempotency key it sends and the success it was created after.
export interface FormOperation {
  nonce: number;
  key: string;
}

// Same nonce (no new success: first render, an error, or a resubmission still in flight) keeps the
// key, so a double submission is one command. A new success starts a new operation with a new key.
export function nextOperation(current: FormOperation, state: ActionState, newKey: () => string): FormOperation {
  return current.nonce === state.nonce ? current : { nonce: state.nonce, key: newKey() };
}
