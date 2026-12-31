import type { IKE_SA, IKEv2_SA, IPSec_SA } from './IPSecTypes';

export interface CryptoEntryReference {
  readonly map: string;
  readonly sequence: number;
  readonly dynamicMap?: { readonly name: string; readonly sequence: number };
}

export interface TunnelReplica<Context, Facts> {
  readonly peer: string;
  readonly ike?: IKE_SA | IKEv2_SA;
  readonly context?: Context;
  readonly serving?: CryptoEntryReference;
  readonly servingFacts?: Facts;
  readonly children: readonly IPSec_SA[];
  readonly startedMs?: number;
  readonly spokenAddress?: string;
  readonly translatedPort?: number;
}

export const REPLICA_SEQUENCE_LEAP = 2 ** 20;

export function replicaSignature({ ike, context, children }: Pick<TunnelReplica<unknown, unknown>, 'ike' | 'context' | 'children'>): string {
  return JSON.stringify([
    ike?.created, context, children.map((sa) => [sa.spiIn, sa.spiOut, sa.outboundSeqNumHigh, sa.outboundSeqNum, sa.replayWindowLastSeqHigh, sa.replayWindowLastSeq]),
  ]);
}
