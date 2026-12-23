export type PolkitVerdict = 'authorized' | 'interaction-required' | 'denied';

export interface PolkitRequest {
  readonly action: string;
  readonly message: string;
  readonly refused: (reason: string) => string;
  readonly keptEverywhere?: boolean;
}

export interface PolkitHost {
  nowMs(): number;
  membersOfGroup(name: string): readonly string[];
  isLocalSession(): boolean;
}

export const POLKIT_REFUSALS: Readonly<Record<Exclude<PolkitVerdict, 'authorized'>, string>> = {
  'interaction-required': 'Interactive authentication required.',
  denied: 'Access denied',
};

const FREE_AT_THE_CONSOLE: ReadonlySet<string> = new Set(['org.freedesktop.login1.reboot', 'org.freedesktop.login1.power-off']);
const ADMIN_GROUPS = ['sudo', 'admin'];
const KEPT_FOR_MS = 5 * 60 * 1000;

export class PolkitAuthority {
  private readonly keptUntil = new Map<string, number>();
  private readonly pending = new Map<string, PolkitVerdict[]>();

  constructor(private readonly host: PolkitHost) {}

  administrators(): string[] {
    const members = [...new Set(ADMIN_GROUPS.flatMap((group) => this.host.membersOfGroup(group)))].filter((name) => name !== 'root');
    return members.length > 0 ? members : ['root'];
  }

  keepsAuthorizations(request: PolkitRequest): boolean {
    return request.keptEverywhere === true || this.host.isLocalSession();
  }

  remembers(uid: number, action: string): boolean {
    return uid === 0 || (FREE_AT_THE_CONSOLE.has(action) && this.host.isLocalSession()) || (this.keptUntil.get(this.subject(uid, action)) ?? 0) > this.host.nowMs();
  }

  conclude(uid: number, request: PolkitRequest, authenticated: boolean): void {
    const subject = this.subject(uid, request.action);
    if (authenticated && this.keepsAuthorizations(request)) this.keptUntil.set(subject, this.host.nowMs() + KEPT_FOR_MS);
    else this.pending.set(subject, [...(this.pending.get(subject) ?? []), authenticated ? 'authorized' : 'denied']);
  }

  verdict(uid: number, action: string): PolkitVerdict {
    if (this.remembers(uid, action)) return 'authorized';
    return this.pending.get(this.subject(uid, action))?.shift() ?? 'interaction-required';
  }

  private subject(uid: number, action: string): string {
    return `${uid} ${action}`;
  }
}
