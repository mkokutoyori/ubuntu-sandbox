export type BanCause = 'Administrative' | 'IPS' | 'APP' | 'AV' | 'DLP' | 'DOS';

export interface BannedSource {
  readonly address: string;
  readonly createdAt: number;
  readonly expiresAt: number | null;
  readonly cause: BanCause;
}

export interface BanRequest {
  readonly cause: BanCause;
  readonly seconds: number;
}

export function quarantineSeconds(expiry: string): number {
  const [, days, hours, minutes] = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?$/.exec(expiry) ?? [];
  return (Number(days ?? 0) * 24 * 60 + Number(hours ?? 0) * 60 + Number(minutes ?? 0)) * 60;
}

export class BannedSources {
  private readonly bans = new Map<string, BannedSource>();

  constructor(private readonly now: () => number) {}

  ban(address: string, { cause, seconds }: BanRequest): BannedSource {
    const createdAt = this.now();
    const ban = Object.freeze({ address, createdAt, cause, expiresAt: seconds <= 0 ? null : createdAt + seconds * 1000 });
    this.bans.set(address, ban);
    return ban;
  }

  lift(address: string): boolean {
    return this.bans.delete(address);
  }

  clear(): void {
    this.bans.clear();
  }

  isBanned(address: string): boolean {
    this.forgetExpired();
    return this.bans.has(address);
  }

  list(): readonly BannedSource[] {
    this.forgetExpired();
    return Object.freeze([...this.bans.values()]);
  }

  keepAcrossReboot(persistency: string): void {
    for (const ban of [...this.bans.values()]) {
      const kept = persistency === 'all' || (persistency === 'permanent-only' && ban.expiresAt === null);
      if (!kept) this.bans.delete(ban.address);
    }
  }

  private forgetExpired(): void {
    const now = this.now();
    for (const ban of [...this.bans.values()]) {
      if (ban.expiresAt !== null && ban.expiresAt <= now) this.bans.delete(ban.address);
    }
  }
}
