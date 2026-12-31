import { splitDistinguishedName } from '@/network/pki/der/DistinguishedName';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { IkePeerFacts } from '@/network/ipsec/IPSecTypes';
import { DEFAULT_L2L_GROUP, DEFAULT_RA_GROUP, type AsaVpnConfiguration } from './AsaVpnConfiguration';

type RulePermits = (map: string, index: number, certificate: X509Certificate) => boolean;

export class ConnectionProfiles {
  constructor(private readonly configuration: AsaVpnConfiguration, private readonly permits: RulePermits) {}

  nameFor(peer: IkePeerFacts): string {
    const candidates = peer.certificate === undefined ? [peer.identity.value, peer.address] : this.namedByCertificate(peer, peer.certificate);
    return candidates.find((name) => this.configuration.tunnelGroups.has(name)) ?? this.usualFor(peer);
  }

  private namedByCertificate({ identity, address }: IkePeerFacts, certificate: X509Certificate): readonly string[] {
    const { groupMethods, groupRules } = this.configuration;
    const rules = [...groupRules].sort((left, right) => left.index - right.index).filter(({ map, index }) => this.permits(map, index, certificate));
    return [
      ...(groupMethods.has('rules') ? rules.map(({ group }) => group) : []),
      ...(groupMethods.has('ou') ? splitDistinguishedName(certificate.subject).filter(({ type }) => type === 'OU').map(({ value }) => value) : []),
      ...(groupMethods.has('ike-id') ? [identity.value] : []), ...(groupMethods.has('peer-ip') ? [address] : []),
    ];
  }

  private usualFor({ method, wantsConfiguration }: IkePeerFacts): string {
    if (method === 'eap' || wantsConfiguration) return (method === 'certificate' ? this.configuration.defaultGroup : undefined) ?? DEFAULT_RA_GROUP;
    return (method === 'certificate' ? this.configuration.defaultGroup : undefined) ?? DEFAULT_L2L_GROUP;
  }
}
