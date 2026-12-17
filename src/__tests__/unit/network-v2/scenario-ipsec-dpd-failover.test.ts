import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { DeadPeerDetector } from '@/network/ipsec/DeadPeerDetector';

describe('Scénario 9 — Failover DPD entre deux passerelles VPN', () => {
  beforeEach(() => {
    resetCounters();
    resetDeviceCounters();
    Logger.reset();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('DeadPeerDetector — RFC 3706', () => {
    it('émet un probe R-U-THERE à chaque intervalle configuré', () => {
      let calls = 0;
      const dpd = new DeadPeerDetector({
        intervalMs: 1000, maxRetries: 3,
        probe: () => { calls++; return true; },
        onDead: () => {},
      });
      dpd.start();
      vi.advanceTimersByTime(3500);
      dpd.stop();
      expect(calls).toBe(3);
    });

    it('déclare le pair mort après maxRetries probes consécutifs sans réponse', () => {
      let dead = false;
      const dpd = new DeadPeerDetector({
        intervalMs: 1000, maxRetries: 3,
        probe: () => false,
        onDead: () => { dead = true; },
      });
      dpd.start();
      vi.advanceTimersByTime(1000); expect(dead).toBe(false);
      vi.advanceTimersByTime(1000); expect(dead).toBe(false);
      vi.advanceTimersByTime(1000); expect(dead).toBe(true);
    });

    it("le délai de détection ≈ intervalMs × maxRetries (paramètres DPD prévisibles)", () => {
      let deadAt = -1;
      const start = 0;
      vi.setSystemTime(new Date(start));
      const dpd = new DeadPeerDetector({
        intervalMs: 500, maxRetries: 4,
        probe: () => false,
        onDead: () => { deadAt = Date.now(); },
      });
      dpd.start();
      vi.advanceTimersByTime(2000);
      expect(deadAt).toBe(2000);
    });

    it("une réponse positive réinitialise le compteur d'échecs", () => {
      let alive = true;
      let dead = false;
      const dpd = new DeadPeerDetector({
        intervalMs: 100, maxRetries: 3,
        probe: () => alive,
        onDead: () => { dead = true; },
      });
      dpd.start();
      alive = false; vi.advanceTimersByTime(200); expect(dead).toBe(false);
      alive = true;  vi.advanceTimersByTime(100); expect(dead).toBe(false);
      alive = false; vi.advanceTimersByTime(300); expect(dead).toBe(true);
    });

    it('stop() empêche toute détection ultérieure', () => {
      let dead = false;
      const dpd = new DeadPeerDetector({
        intervalMs: 100, maxRetries: 2,
        probe: () => false,
        onDead: () => { dead = true; },
      });
      dpd.start();
      dpd.stop();
      vi.advanceTimersByTime(10000);
      expect(dead).toBe(false);
    });
  });
});
