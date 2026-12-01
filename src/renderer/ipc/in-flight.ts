/**
 * The calls still waiting for main's answer, by the promise each settles with: what a window
 * waits on before telling main its last edits are saved (src/renderer/app/flush.ts).
 */
export interface InFlight {
  track(call: Promise<unknown>): void;
  // how many calls are waiting
  readonly size: number;
  // resolves once no call is waiting, including any sent meanwhile; never rejects
  settled(): Promise<void>;
}

export function createInFlight(): InFlight {
  const pending = new Set<Promise<unknown>>();
  return {
    track(call) {
      const settled = call.then(
        () => undefined,
        () => undefined,
      );
      pending.add(settled);
      void settled.then(() => pending.delete(settled));
    },
    get size() {
      return pending.size;
    },
    async settled() {
      while (pending.size > 0) await Promise.allSettled(pending);
    },
  };
}
