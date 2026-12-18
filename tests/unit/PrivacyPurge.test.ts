import { describe, expect, it, vi } from 'vitest';
import {
  purgeAllSessions,
  registerPurgeHandler,
} from '@/presentation/privacy/purge';

describe('Privacy purge registry', () => {
  it('runs all registered handlers when purgeAllSessions is called', () => {
    const first = vi.fn();
    const second = vi.fn();

    const unsubFirst = registerPurgeHandler(first);
    const unsubSecond = registerPurgeHandler(second);

    try {
      purgeAllSessions();
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
    } finally {
      unsubFirst();
      unsubSecond();
    }
  });

  it('stops invoking a handler after unregistering it', () => {
    const kept = vi.fn();
    const removed = vi.fn();

    const unsubKept = registerPurgeHandler(kept);
    const unsubRemoved = registerPurgeHandler(removed);

    try {
      unsubRemoved();
      unsubRemoved();
      purgeAllSessions();

      expect(removed).not.toHaveBeenCalled();
      expect(kept).toHaveBeenCalledTimes(1);
    } finally {
      unsubKept();
    }
  });

  it('isolates errors so a failing handler never blocks other handlers', () => {
    const before = vi.fn();
    const failing = vi.fn(() => {
      throw new Error('simulated purge failure');
    });
    const after = vi.fn();

    const unsubBefore = registerPurgeHandler(before);
    const unsubFailing = registerPurgeHandler(failing);
    const unsubAfter = registerPurgeHandler(after);

    try {
      expect(() => purgeAllSessions()).not.toThrow();
      expect(before).toHaveBeenCalledTimes(1);
      expect(failing).toHaveBeenCalledTimes(1);
      expect(after).toHaveBeenCalledTimes(1);
    } finally {
      unsubBefore();
      unsubFailing();
      unsubAfter();
    }
  });

  it('safely executes all handlers even if one unregisters itself during purge', () => {
    const after = vi.fn();
    let unsubSelf: (() => void) | null = null;
    const selfUnregister = vi.fn(() => {
      unsubSelf?.();
    });

    unsubSelf = registerPurgeHandler(selfUnregister);
    const unsubAfter = registerPurgeHandler(after);

    try {
      purgeAllSessions();
      expect(selfUnregister).toHaveBeenCalledTimes(1);
      expect(after).toHaveBeenCalledTimes(1);

      purgeAllSessions();
      expect(selfUnregister).toHaveBeenCalledTimes(1);
      expect(after).toHaveBeenCalledTimes(2);
    } finally {
      unsubSelf();
      unsubAfter();
    }
  });
});
