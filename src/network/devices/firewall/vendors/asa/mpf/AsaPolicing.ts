import { CarPolicer, type CarDirection, type CarRule } from '@/network/qos/CarPolicer';

export interface AsaPoliceRate {
  readonly bitsPerSecond: number;
  readonly burstBytes?: number;
  readonly conformAction: 'transmit' | 'drop';
  readonly exceedAction: 'transmit' | 'drop';
}

export const POLICE_DIRECTIONS: readonly CarDirection[] = ['input', 'output'];
const DEFAULT_BURST_DIVISOR = 32;
const RATE_WINDOW_MS = 300_000;

export const burstOf = ({ bitsPerSecond, burstBytes }: AsaPoliceRate): number => burstBytes ?? Math.floor(bitsPerSecond / DEFAULT_BURST_DIVISOR);

export function renderPolice(direction: CarDirection, rate: AsaPoliceRate): string {
  const { bitsPerSecond, burstBytes, conformAction, exceedAction } = rate;
  const usual = conformAction === 'transmit' && exceedAction === 'drop';
  return `police ${direction} ${bitsPerSecond}${burstBytes === undefined ? '' : ` ${burstBytes}`}${usual ? '' : ` conform-action ${conformAction} exceed-action ${exceedAction}`}`;
}

interface Sample { readonly atMs: number; readonly bytes: number; readonly conformed: boolean }

export class PoliceBucket {
  private readonly policer = new CarPolicer();
  private readonly rule: CarRule;
  private samples: Sample[] = [];

  constructor(readonly direction: CarDirection, private readonly rate: AsaPoliceRate, nowMs: number) {
    const burst = burstOf(rate);
    this.rule = {
      direction, bitsPerSecond: rate.bitsPerSecond, normalBurstBytes: burst, maxBurstBytes: burst, conformAction: rate.conformAction, exceedAction: rate.exceedAction,
      raw: renderPolice(direction, rate), tokens: burst, lastRefillMs: nowMs, conformedPackets: 0, conformedBytes: 0, exceededPackets: 0, exceededBytes: 0, lastPacketMs: null,
    };
    this.policer.add(this.rule);
  }

  admits(bytes: number, nowMs: number): boolean {
    const before = this.rule.conformedPackets;
    const admitted = this.policer.police(this.direction, bytes, nowMs);
    this.samples = this.samples.filter(({ atMs }) => nowMs - atMs < RATE_WINDOW_MS);
    this.samples.push({ atMs: nowMs, bytes, conformed: this.rule.conformedPackets > before });
    return admitted;
  }

  resetCounters(): void {
    this.samples = [];
    Object.assign(this.rule, { conformedPackets: 0, conformedBytes: 0, exceededPackets: 0, exceededBytes: 0 });
  }

  private bitRate(conformed: boolean, nowMs: number): number {
    const bytes = this.samples.filter((sample) => sample.conformed === conformed && nowMs - sample.atMs < RATE_WINDOW_MS).reduce((sum, sample) => sum + sample.bytes, 0);
    return Math.floor((bytes * 8 * 1000) / RATE_WINDOW_MS);
  }

  lines(nameif: string, nowMs: number): string[] {
    const { conformedPackets, conformedBytes, exceededPackets, exceededBytes } = this.rule;
    return [
      `      ${this.direction === 'input' ? 'Input' : 'Output'} police Interface ${nameif}:`,
      `        cir ${this.rate.bitsPerSecond} bps, bc ${burstOf(this.rate)} bytes`,
      `        conformed ${conformedPackets} packets, ${conformedBytes} bytes; actions: ${this.rate.conformAction}`,
      `        exceeded ${exceededPackets} packets, ${exceededBytes} bytes; actions: ${this.rate.exceedAction}`,
      `        conformed ${this.bitRate(true, nowMs)} bps, exceed ${this.bitRate(false, nowMs)} bps`,
    ];
  }
}
