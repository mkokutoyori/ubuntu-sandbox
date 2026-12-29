import type { CiscoRouter } from '../../CiscoRouter';
import { getSecurityConfig, mapRevocationCheck } from '../../shells/cisco/CiscoSecurityCommands';
import type { PkiTrustpoint } from '../security/CiscoSecurityConfig';
import { anticipatePublishedCrl, publishedCrlFor } from './PublishedCrl';

export function installTrustpointIdentity(router: CiscoRouter, trustpoint: PkiTrustpoint): void {
  if (!trustpoint.caCert) return;
  const revocationCheck = mapRevocationCheck(trustpoint.revocationCheck);
  const verifier = {
    trustpoint: trustpoint.name,
    peerPolicy: trustpoint,
    crlSource: (cert) => publishedCrlFor(router, trustpoint, cert),
    trustAnchors: getSecurityConfig(router).trustAnchorsFor(trustpoint),
    crls: trustpoint.crl ? [trustpoint.crl] : [],
    revocationCheck,
  };
  if (!trustpoint.localCert || !trustpoint.localKey) {
    router.installIkePeerVerifier(verifier);
    return;
  }
  router.installIkeCertAuth({ ...verifier, localCert: trustpoint.localCert, localKey: trustpoint.localKey });
  if (revocationCheck === 'crl' || revocationCheck === 'crl-strict') anticipatePublishedCrl(router, trustpoint, trustpoint.localCert);
}

export function installTrustpointIdentities(router: CiscoRouter): void {
  for (const trustpoint of getSecurityConfig(router).pkiTrustpoints.values()) installTrustpointIdentity(router, trustpoint);
}
