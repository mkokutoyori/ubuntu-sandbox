import type { DeviceType } from '@/network/core/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { isPackedTextsHost } from '@/network/equipment/HostCapabilities';
import { IdleQueue } from '@/lib/IdleQueue';
import type { LigneTerminal, TerminalManager } from './sessions/TerminalManager';
import type { TerminalSession } from './sessions/TerminalSession';

const NO_SESSIONS: Map<string, TerminalSession> = new Map();

const loadSessionFactory = () => import('./sessions/sessionFactory');

class LazyTerminalManager {
  private real: TerminalManager | null = null;
  private loading: Promise<TerminalManager> | null = null;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getVersion = (): number => (this.real === null ? 0 : this.real.getVersion() + 1);

  getAllSessions(): Map<string, TerminalSession> {
    return this.real === null ? NO_SESSIONS : this.real.getAllSessions();
  }

  getSession(sessionId: string): TerminalSession | undefined {
    return this.real?.getSession(sessionId);
  }

  closeTerminal(sessionId: string): void {
    this.real?.closeTerminal(sessionId);
  }

  async openTerminal(device: Equipment, line?: LigneTerminal, runAsAdministrator = false): Promise<string | null> {
    const [manager, { loadSessionForDevice }] = await Promise.all([this.load(), loadSessionFactory()]);
    await loadSessionForDevice(device);
    const sessionId = manager.openTerminal(device, line, runAsAdministrator);
    if (sessionId !== null && isPackedTextsHost(device)) void new IdleQueue().turn().then(() => device.readPackedTextsAhead());
    return sessionId;
  }

  async prepareFor(type: DeviceType): Promise<void> {
    const [{ loadSessionForType }] = await Promise.all([loadSessionFactory(), this.load()]);
    await loadSessionForType(type);
  }

  async rehearsalFor(type: DeviceType): Promise<(device: Equipment) => void> {
    const { loadSessionForType, rehearseSession } = await loadSessionFactory();
    await loadSessionForType(type);
    return rehearseSession;
  }

  load(): Promise<TerminalManager> {
    if (this.loading === null) {
      this.loading = import('./sessions/TerminalManager').then(({ getTerminalManager }) => {
        const manager = getTerminalManager();
        this.real = manager;
        manager.subscribe(() => this.notify());
        this.notify();
        return manager;
      }, (error) => {
        this.loading = null;
        throw error;
      });
    }
    return this.loading;
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

export const lazyTerminalManager = new LazyTerminalManager();
