import type { IKEv2Policy } from '../IPSecTypes';
import { describeLocalMatch } from '../Ikev2LocalEnd';

export function ikev2PolicyView(name: string, { fvrf, localMatches, proposalNames }: IKEv2Policy): string {
  return [
    ` IKEv2 policy : ${name}`,
    `      Match fvrf  : ${fvrf ?? 'global'}`,
    ...(localMatches?.length ? localMatches.map(describeLocalMatch) : ['any ']).map((address) => `      Match address local : ${address}`),
    ...proposalNames.map((proposal) => `      Proposal    : ${proposal}`),
  ].join('\n');
}
