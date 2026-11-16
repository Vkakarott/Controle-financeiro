import { describe, expect, it } from "vitest";
import { IDLE, nextOperation, type ActionState } from "./action-state";

const keys = () => {
  let n = 0;
  return () => `key-${++n}`;
};

describe("nextOperation", () => {
  it("keeps the key while nothing succeeded, so a resubmission reuses it", () => {
    const start = { nonce: IDLE.nonce, key: "key-0" };
    const error: ActionState = { status: "error", message: "Falhou.", nonce: 0 };
    expect(nextOperation(start, IDLE, keys())).toBe(start);
    expect(nextOperation(start, error, keys())).toBe(start);
  });

  it("starts a new key after each success, and only once per success", () => {
    const newKey = keys();
    const first: ActionState = { status: "ok", message: "Salvo.", nonce: 111 };
    const afterFirst = nextOperation({ nonce: 0, key: "key-0" }, first, newKey);
    expect(afterFirst).toEqual({ nonce: 111, key: "key-1" });
    expect(nextOperation(afterFirst, first, newKey)).toBe(afterFirst);
    expect(nextOperation(afterFirst, { ...first, nonce: 222 }, newKey)).toEqual({ nonce: 222, key: "key-2" });
  });
});
