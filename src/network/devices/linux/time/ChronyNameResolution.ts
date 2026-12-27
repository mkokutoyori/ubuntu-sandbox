import type { AddressInfo, HostLookupFailure } from '../nss/HostLookup';
import { isHostLookupFailure, isTemporaryLookupFailure } from '../nss/HostLookup';
import { isValidIPv4 } from '../../../core/ip';

const RESOLVE_INTERVAL_UNIT_SECONDS = 7;
const MIN_RESOLVE_INTERVAL = 2;
const MAX_RESOLVE_INTERVAL = 9;

export interface ChronyResolverPort {
  addressInfo(name: string): Promise<AddressInfo | HostLookupFailure>;
  schedule(callback: () => void, delayMs: number): () => void;
}

export interface NamedSource {
  readonly name: string;
  readonly wanted: () => number;
  readonly install: (address: string) => boolean;
}

export class ChronyNameResolution {
  private sources: NamedSource[] = [];
  private interval = 0;
  private cancelRetry: (() => void) | null = null;
  private running = false;
  private restart = false;
  private generation = 0;

  constructor(
    private readonly port: ChronyResolverPort,
    private readonly invalidHost: (name: string) => void,
  ) {}

  reset(): void {
    this.generation++;
    this.sources = [];
    this.interval = 0;
    this.cancelRetry?.();
    this.cancelRetry = null;
    this.running = false;
    this.restart = false;
  }

  append(source: NamedSource): void { this.sources.push(source); }

  forget(name: string): void { this.sources = this.sources.filter((source) => source.name !== name); }

  resolve(): void {
    if (this.sources.length === 0) return;
    if (this.running) { this.restart = true; return; }
    if (this.cancelRetry !== null) {
      this.cancelRetry();
      this.cancelRetry = null;
      this.interval--;
    }
    this.running = true;
    const { generation } = this;
    queueMicrotask(() => { if (generation === this.generation) void this.round(generation); });
  }

  private async round(generation: number): Promise<void> {
    this.running = true;
    do {
      this.restart = false;
      this.sources = this.sources.filter((source) => source.wanted() > 0);
      for (const source of [...this.sources]) {
        const found = await this.port.addressInfo(source.name);
        if (generation !== this.generation) return;
        if (!this.sources.includes(source)) continue;
        if (isHostLookupFailure(found)) {
          if (isTemporaryLookupFailure(found)) continue;
          this.invalidHost(source.name);
          this.sources = this.sources.filter((other) => other !== source);
          continue;
        }
        for (const address of found.addresses) {
          if (source.wanted() <= 0) break;
          if (isValidIPv4(address)) source.install(address);
        }
        if (source.wanted() <= 0) this.sources = this.sources.filter((other) => other !== source);
      }
    } while (this.restart && this.sources.length > 0);
    this.running = false;
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (this.sources.length === 0) { this.interval = 0; return; }
    this.interval = Math.min(MAX_RESOLVE_INTERVAL, Math.max(MIN_RESOLVE_INTERVAL, this.interval + 1));
    this.cancelRetry = this.port.schedule(() => {
      this.cancelRetry = null;
      void this.round(this.generation);
    }, RESOLVE_INTERVAL_UNIT_SECONDS * 2 ** this.interval * 1000);
  }
}
