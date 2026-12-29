import type { CiscoRouter } from '../../CiscoRouter';
import { getSecurityConfig, mapRevocationCheck } from '../../shells/cisco/CiscoSecurityCommands';
import type { PkiTrustpoint } from '../security/CiscoSecurityConfig';
import { anticipatePublishedCrl, publishedCrlFor } from './PublishedCrl';

export function installTrustpointIdentity(router: CiscoRouter, trustpoint: PkiTrustpoint): void {
  if (!trustpoint.caCert || !trustpoint.localCert || !trustpoint.localKey) return;
  const revocationCheck = mapRevocationCheck(trustpoint.revocationCheck);
  router.installIkeCertAuth({
    trustpoint: trustpoint.name,
    certificateMap: () => trustpoint.certificateMap,
    crlSource: (cert) => publishedCrlFor(router, trustpoint, cert),
    localCert: trustpoint.localCert, localKey: trustpoint.localKey,
    trustAnchors: getSecurityConfig(router).trustAnchorsFor(trustpoint),
    crls: trustpoint.crl ? [trustpoint.crl] : [],
    revocationCheck,
  });
  if (revocationCheck === 'crl' || revocationCheck === 'crl-strict') anticipatePublishedCrl(router, trustpoint, trustpoint.localCert);
}

export function installTrustpointIdentities(router: CiscoRouter): void {
  for (const trustpoint of getSecurityConfig(router).pkiTrustpoints.values()) installTrustpointIdentity(router, trustpoint);
}
