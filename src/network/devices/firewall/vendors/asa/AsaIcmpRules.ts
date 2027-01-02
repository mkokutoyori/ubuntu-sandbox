import { IP_PROTO_ICMP, IPAddress, type ICMPPacket, type IPv4Packet } from '../../../../core/types';
import { icmpTypeNumber } from '../../session/FlowKey';
import { IcmpErrorTokenBucket, type TokenBucketSetting } from '../../../router/IcmpErrorTokenBucket';
import { asaIcmpName } from './acl/AsaLiterals';

export interface AsaIcmpRule {
  readonly permits: boolean;
  readonly network: string;
  readonly mask: string;
  readonly type?: number;
  readonly nameif: string;
}

export interface UnreachableRate { readonly rate: number; readonly burst: number }

export const DEFAULT_UNREACHABLE_RATE: UnreachableRate = Object.freeze({ rate: 1, burst: 1 });

const bucketOf = ({ rate, burst }: UnreachableRate): TokenBucketSetting => ({ intervalMs: 1000 / rate, bucketSize: burst });

export class AsaIcmpRules {
  readonly rules: AsaIcmpRule[] = [];
  private unreachableRate = DEFAULT_UNREACHABLE_RATE;
  private readonly errors: IcmpErrorTokenBucket;

  constructor(now: () => number) { this.errors = new IcmpErrorTokenBucket(bucketOf(DEFAULT_UNREACHABLE_RATE), now); }

  get unreachable(): UnreachableRate { return this.unreachableRate; }

  set unreachable(rate: UnreachableRate) {
    this.unreachableRate = rate;
    this.errors.configure(bucketOf(rate));
  }

  admitsError(): boolean { return this.errors.admit(); }

  admits(nameif: string | undefined, packet: IPv4Packet): boolean {
    if (packet.protocol !== IP_PROTO_ICMP) return true;
    const here = this.rules.filter((rule) => rule.nameif === nameif);
    if (here.length === 0) return true;
    const type = icmpTypeNumber((packet.payload as ICMPPacket).icmpType);
    const source = packet.sourceIP.toUint32();
    const inside = ({ network, mask }: AsaIcmpRule): boolean => {
      const bits = new IPAddress(mask).toUint32();
      return ((source & bits) >>> 0) === ((new IPAddress(network).toUint32() & bits) >>> 0);
    };
    return here.find((rule) => (rule.type === undefined || rule.type === type) && inside(rule))?.permits ?? false;
  }

  lines(): string[] {
    const { rate, burst } = this.unreachable;
    return [
      `icmp unreachable rate-limit ${rate} burst-size ${burst}`,
      ...this.rules.map((rule) => ['icmp', rule.permits ? 'permit' : 'deny', where(rule), ...(rule.type === undefined ? [] : [asaIcmpName(rule.type)]), rule.nameif].join(' ')),
    ];
  }

  clear(): void {
    this.rules.length = 0;
    this.unreachable = DEFAULT_UNREACHABLE_RATE;
  }
}

function where({ network, mask }: AsaIcmpRule): string {
  if (mask === '0.0.0.0') return 'any';
  return mask === '255.255.255.255' ? `host ${network}` : `${network} ${mask}`;
}
