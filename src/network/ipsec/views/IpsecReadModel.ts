import type { CryptoMapEntry, IPSec_SA, ISAKMPPolicy, TransformSet } from '../IPSecTypes';

export type IkeVersion = 1 | 2;
export type IkeAuthentication = 'pre-share' | 'rsa-sig' | 'rsa-encr';

export interface LivenessView {
  readonly intervalSeconds: number;
  readonly retryIntervalSeconds: number | null;
  readonly retries: number;
  readonly onDemand: boolean;
}

export interface IkeSaView {
  readonly version: IkeVersion;
  readonly connId: number;
  readonly localAddress: string;
  readonly fvrf?: string;
  readonly remoteAddress: string;
  readonly port: number;
  readonly state: string;
  readonly aggressive: boolean;
  readonly established: boolean;
  readonly initiator: boolean;
  readonly encryption: string;
  readonly integrity: string;
  readonly prf?: string;
  readonly dhGroup: number;
  readonly authentication: IkeAuthentication;
  readonly eap?: { readonly proves: 'local' | 'remote'; readonly identity?: string; readonly serverSigns: boolean };
  readonly lifetimeSeconds: number;
  readonly ageSeconds: number;
  readonly establishedAtMs: number;
  readonly natTraversal: boolean;
  readonly liveness: LivenessView | null;
  readonly livenessRequests: number;
  readonly localSpi: string;
  readonly remoteSpi: string | null;
  readonly localIdentity: string;
  readonly remoteIdentity: string;
  readonly peerName: string | null;
  readonly failureReason?: string;
}

export interface NegotiationFailure {
  readonly remoteAddress: string;
  readonly port: number;
  readonly version: IkeVersion;
  readonly reason: string;
  readonly atMs: number;
}

export interface IpsecSaView {
  readonly sa: Readonly<IPSec_SA>;
  readonly ikeVersion: IkeVersion;
  readonly inboundConnId: number;
  readonly outboundConnId: number;
  readonly interfaceName: string;
  readonly policyName: string;
  readonly policySequence: number;
  readonly policyKind: 'isakmp' | 'template';
  readonly remainingSeconds: number;
  readonly ageSeconds: number;
  readonly inboundRemainingKilobytes: number | null;
  readonly outboundRemainingKilobytes: number | null;
}

export interface IpsecPolicyView {
  readonly name: string;
  readonly interfaces: readonly string[];
  readonly entries: readonly IpsecPolicyEntryView[];
  readonly dynamicReferences: ReadonlyArray<{ readonly sequence: number; readonly mapName: string }>;
}

export interface IpsecPolicyEntryView {
  readonly sequence: number;
  readonly entry: Readonly<CryptoMapEntry>;
  readonly currentPeer: string | null;
  readonly lifetimeSeconds: number;
  readonly lifetimeKilobytes: number;
  readonly transformSets: ReadonlyArray<{ readonly name: string; readonly transforms: readonly string[] }>;
}

export interface IpsecDefaultsView {
  readonly lifetimeSeconds: number;
  readonly lifetimeKilobytes: number;
  readonly replayWindowSize: number;
  readonly liveness: LivenessView | null;
  readonly natTraversal: boolean;
}

export type IkeProposalView = Readonly<ISAKMPPolicy>;
export type IpsecProposalView = Readonly<TransformSet>;
