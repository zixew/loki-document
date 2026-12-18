type PurgeHandler = () => void;

const purgeHandlers = new Set<PurgeHandler>();

export function registerPurgeHandler(fn: PurgeHandler): () => void {
  purgeHandlers.add(fn);
  return () => {
    purgeHandlers.delete(fn);
  };
}

export function purgeAllSessions(): void {
  const snapshot = Array.from(purgeHandlers);
  for (const handler of snapshot) {
    try {
      handler();
    } catch {
      // Isolate individual handler failures so every other session still purges
    }
  }
}
