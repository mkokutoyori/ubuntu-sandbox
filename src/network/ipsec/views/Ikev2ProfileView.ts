import type { DPDConfig, IKEv2Profile } from '../IPSecTypes';
import { IPSEC_CONSTANTS } from '@/network/core/constants';
import { describeLocalMatch } from '../Ikev2LocalEnd';
import { describeLocalIdentity, describeRemoteMatch } from '../Ikev2Identity';

export interface Ikev2ProfileUse {
  readonly references: number;
  readonly dpd?: DPDConfig;
  readonly natKeepalive?: number;
}

const orNone = (lines: readonly string[]): string[] => (lines.length === 0 ? ['   none'] : lines.map((line) => `   ${line}`));

const eapOptions = ({ remoteEap }: IKEv2Profile): string => [
  ...(remoteEap?.queryIdentity ? ['query-identity'] : []), ...(remoteEap?.timeoutSeconds === undefined ? [] : [`timeout ${remoteEap.timeoutSeconds}`]),
].join(', ');

export function ikev2ProfileView(profile: IKEv2Profile, use: Ikev2ProfileUse): string {
  const trustpoints = [...new Set([profile.signTrustpoint, profile.verifyTrustpoint])].filter(Boolean);
  const { dpd } = use;
  const maps = profile.certificateMaps ?? [];
  return [
    `IKEv2 profile: ${profile.name}`, ` Ref Count: ${use.references}`, ' Match criteria:', `  Fvrf: ${profile.fvrf ?? 'global'}`,
    ...(profile.localMatches?.length ? ['  Local address/interface:', ...profile.localMatches.map((match) => `   ${describeLocalMatch(match)}`)] : ['  Local address/interface: none']),
    '  Identities:', ...orNone((profile.remoteIdentities ?? []).map(describeRemoteMatch)), ...(maps.length === 0 ? ['  Certificate maps: none'] : ['  Certificate maps:', ...maps.map((label) => `   ${label}`)]),
    ` Local identity: ${profile.identityLocal ? describeLocalIdentity(profile.identityLocal) : 'none'}`, ' Remote identity: none',
    ` Local authentication method: ${profile.authLocal || 'none'}`, ` Remote authentication method(s): ${profile.authRemote.join(', ') || 'none'}`,
    ` EAP options: ${eapOptions(profile) || 'none'}`, ` Keyring: ${profile.keyringLocalName ?? profile.keyringName ?? 'none'}`,
    ` Trustpoint(s): ${trustpoints.length === 0 ? 'none' : trustpoints.join(', ')}`,
    ` Lifetime: ${profile.lifetime ?? IPSEC_CONSTANTS.DEFAULT_IKEV2_SA_LIFETIME_S} seconds`,
    ` DPD: ${dpd ? `interval ${dpd.interval}, retry-interval ${dpd.retryInterval ?? 2}, ${dpd.mode}` : 'disabled'}`,
    ` NAT-keepalive: ${use.natKeepalive ? `${use.natKeepalive} seconds` : 'disabled'}`, ' Ivrf: none', ' Virtual-template: none', ' mode auto: none',
    ' AAA AnyConnect EAP authentication mlist: none', ` AAA EAP authentication mlist: ${profile.eapAuthenticationList ?? 'none'}`, ' AAA authentication mlist: none', ' AAA Accounting: none',
    ' AAA group authorization: none', ' AAA user authorization: none',
  ].join('\n');
}
