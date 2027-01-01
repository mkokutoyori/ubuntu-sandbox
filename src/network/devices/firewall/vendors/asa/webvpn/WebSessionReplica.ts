import type { Ipv6Lease } from '../vpn/AsaRemoteAccess';

export interface WebSessionReplica {
  readonly browser: boolean;
  readonly index: number;
  readonly cookie: string;
  readonly user: string;
  readonly group: string;
  readonly from: string;
  readonly agent: string;
  readonly cipherSuite: string;
  readonly ageMs: number;
  readonly idleMs: number;
  readonly byCertificate: boolean;
  readonly address?: string;
  readonly netmask?: string;
  readonly nameif?: string;
  readonly pool?: string;
  readonly ipv6?: Ipv6Lease;
}
