const FIRST_RETRY_SECONDS = 1;
const LONGEST_RETRY_SECONDS = 64;
const RENEWALS_PER_HOLDTIME = 3;

export interface NhrpRegistrarHost {
  serversOf(iface: string): readonly { address: string; registered: boolean }[];
  isTunnelUp(iface: string): boolean;
  holdtimeSeconds(iface: string): number;
  register(iface: string, server: string): void;
  after(milliseconds: number, work: () => void): symbol;
  cancel(timer: symbol): void;
}

export class NhrpRegistrar {
  private readonly timers = new Map<string, symbol>();

  constructor(private readonly host: NhrpRegistrarHost) {}

  start(iface: string): void {
    this.stop(iface);
    this.attempt(iface, FIRST_RETRY_SECONDS);
  }

  stop(iface: string): void {
    const timer = this.timers.get(iface);
    if (timer !== undefined) this.host.cancel(timer);
    this.timers.delete(iface);
  }

  private attempt(iface: string, retrySeconds: number): void {
    if (!this.host.isTunnelUp(iface) || this.host.serversOf(iface).length === 0) return;
    for (const { address } of this.host.serversOf(iface)) this.host.register(iface, address);
    const registered = this.host.serversOf(iface).every(server => server.registered);
    const waitSeconds = registered
      ? this.host.holdtimeSeconds(iface) / RENEWALS_PER_HOLDTIME : retrySeconds;
    const nextRetry = registered ? FIRST_RETRY_SECONDS : Math.min(retrySeconds * 2, LONGEST_RETRY_SECONDS);
    this.timers.set(iface, this.host.after(waitSeconds * 1000, () => this.attempt(iface, nextRetry)));
  }
}
