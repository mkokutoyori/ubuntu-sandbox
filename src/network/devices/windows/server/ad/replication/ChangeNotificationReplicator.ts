import type { IScheduler, TimerHandle } from '@/events/Scheduler';

export const INTRA_SITE_NOTIFICATION_DELAY_MS = 15_000;

export interface ReplicationPeer {
  readonly address: string;
  readonly sameSite: boolean;
  readonly intervalMs: number;
}

export interface ChangeNotificationPort {
  peers(): readonly ReplicationPeer[];
  notify(address: string): void;
}

export class ChangeNotificationReplicator {
  private settleTimer: TimerHandle | null = null;
  private readonly interSiteTimers = new Map<string, TimerHandle>();

  constructor(
    private readonly scheduler: () => IScheduler,
    private readonly port: ChangeNotificationPort,
  ) {}

  changed(exceptAddress?: string): void {
    const scheduler = this.scheduler();
    if (this.settleTimer === null) {
      this.skipped = exceptAddress ?? null;
      this.settleTimer = scheduler.setTimeout(() => {
        this.settleTimer = null;
        this.notifyIntraSitePeers();
      }, INTRA_SITE_NOTIFICATION_DELAY_MS);
    } else if (this.skipped !== (exceptAddress ?? null)) {
      this.skipped = null;
    }
    for (const peer of this.port.peers()) {
      if (peer.sameSite || peer.address === exceptAddress || this.interSiteTimers.has(peer.address)) continue;
      this.interSiteTimers.set(peer.address, scheduler.setTimeout(() => {
        this.interSiteTimers.delete(peer.address);
        this.port.notify(peer.address);
      }, peer.intervalMs));
    }
  }

  stop(): void {
    const scheduler = this.scheduler();
    if (this.settleTimer !== null) scheduler.clear(this.settleTimer);
    for (const timer of this.interSiteTimers.values()) scheduler.clear(timer);
    this.settleTimer = null;
    this.interSiteTimers.clear();
  }

  private skipped: string | null = null;

  private notifyIntraSitePeers(): void {
    for (const peer of this.port.peers()) {
      if (peer.sameSite && peer.address !== this.skipped) this.port.notify(peer.address);
    }
  }
}
