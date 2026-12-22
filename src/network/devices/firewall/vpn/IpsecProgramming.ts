import type { PkiPeerStore } from './PkiPeers';
import { PeapMsChapV2InnerAuthServer } from '../../../radius/eaptls/PeapMsChapV2InnerAuth';
import type { OcspPolicyStore } from './OcspPolicy';
import type { OcspWireDeps } from '../../../http/ocsp/OcspHttpClient';
import type { X509Certificate } from '../../../pki/X509Certificate';
import type { IPSecEngine } from '../../../ipsec/IPSecEngine';
import type { CryptoMapEntry, SATrafficSelector } from '../../../ipsec/IPSecTypes';
import type {
  IpsecProposal, IpsecTunnelTable, Phase1Tunnel, Phase2Tunnel,
} from './IpsecTunnelTable';
import type { CertificateStore } from './CertificateStore';
import { CertificateVerifier } from '../../../pki/CertificateVerifier';

export function cryptoMapName(tunnel: string): string {
  return `FORTI_${tunnel}`;
}

export function cryptoEntryFor(
  engine: IPSecEngine, tunnel: string,
): CryptoMapEntry | undefined {
  return engine.getCryptoMap(cryptoMapName(tunnel))?.staticEntries.get(1);
}

function wildcardOf(mask: string): string {
  const octets = mask.split('.').map(part => Number.parseInt(part, 10));
  if (octets.length !== 4 || octets.some(value => Number.isNaN(value))) return '';
  return octets.map(value => 255 - value).join('.');
}

function selectorsOf(phase2: Phase2Tunnel | undefined): SATrafficSelector | undefined {
  if (!phase2) return undefined;
  if (phase2.sourceSubnet.length === 0 || phase2.destinationSubnet.length === 0) {
    return undefined;
  }
  return {
    srcAddress: phase2.sourceSubnet,
    srcWildcard: wildcardOf(phase2.sourceMask),
    dstAddress: phase2.destinationSubnet,
    dstWildcard: wildcardOf(phase2.destinationMask),
    protocol: 0, srcPort: 0, dstPort: 0,
  };
}

export function requestsConfiguration(tunnel: {
  modeCfg?: boolean; poolStart?: string; poolEnd?: string;
}): boolean {
  return tunnel.modeCfg === true
    && (tunnel.poolStart ?? '').length === 0
    && (tunnel.poolEnd ?? '').length === 0;
}

export function transformSetName(tunnel: string): string {
  return `TS_${tunnel}`;
}

const ESP_CIPHER_TRANSFORMS: Readonly<Record<string, string>> = Object.freeze({
  null: 'esp-null',
  des: 'esp-des',
  '3des': 'esp-3des',
  aes128: 'esp-aes',
  aes192: 'esp-aes-192',
  aes256: 'esp-aes-256',
  aes128gcm: 'esp-gcm',
  aes256gcm: 'esp-gcm-256',
  chacha20poly1305: 'esp-chacha20-poly1305',
  aria128: 'esp-aria-128',
  aria192: 'esp-aria-192',
  aria256: 'esp-aria-256',
  seed: 'esp-seed',
});

const ESP_INTEGRITY_TRANSFORMS: Readonly<Record<string, string>> = Object.freeze({
  md5: 'esp-md5-hmac',
  sha1: 'esp-sha-hmac',
  sha256: 'esp-sha256-hmac',
  sha384: 'esp-sha384-hmac',
  sha512: 'esp-sha512-hmac',
});

export function transformsOf(proposal: IpsecProposal): string[] {
  const cipher = ESP_CIPHER_TRANSFORMS[proposal.cipher];
  const integrity = ESP_INTEGRITY_TRANSFORMS[proposal.integrity];
  return [...(cipher ? [cipher] : []), ...(integrity ? [integrity] : [])];
}

function transformSetsOf(engine: IPSecEngine, tunnel: string, proposals: readonly IpsecProposal[]): string[] {
  return proposals.map((proposal, index) => {
    const name = index === 0 ? transformSetName(tunnel) : `${transformSetName(tunnel)}_${index + 1}`;
    engine.addTransformSet(name, transformsOf(proposal));
    return name;
  });
}

export interface IpsecIdentitySources {
  groupMembers(name: string): readonly string[];
  mschapSecretOf?(user: string): string | undefined;
  serverName?(): string;
  readonly pkiPeers?: PkiPeerStore;
  readonly ocsp?: { readonly policy: OcspPolicyStore; readonly deps: OcspWireDeps };
}

export function programIpsecEngine(
  engine: IPSecEngine, tunnels: IpsecTunnelTable,
  certificates?: CertificateStore, now?: () => number,
  identities?: IpsecIdentitySources,
): void {
  let priority = 10;
  if (certificates) programCertificateAuth(engine, tunnels, certificates, now, identities?.pkiPeers, identities?.ocsp);
  programLiveness(engine, tunnels);

  for (const tunnel of tunnels.all()) {
    const selectors = tunnels.selectorsOf(tunnel.name);
    const proposals = selectors[0]?.proposals ?? tunnel.proposals;

    for (const proposal of tunnel.proposals) {
      for (const group of tunnel.dhGroups) {
        const policy = engine.getOrCreateISAKMPPolicy(priority++);
        policy.encryption = ikeEncryption(proposal);
        policy.hash = proposal.integrity;
        policy.group = group;
        policy.auth = tunnel.authMethod === 'signature' ? 'rsa-sig' : 'pre-share';
        policy.lifetime = tunnel.keyLifeSeconds;
      }
    }

    if (tunnel.authMethod !== 'signature' && tunnel.presharedKey.length > 0) {
      engine.addPreSharedKey(tunnel.remoteGateway, tunnel.presharedKey);
    }

    const entry = engine.getOrCreateCryptoMapEntry(cryptoMapName(tunnel.name), 1);
    entry.peers = [tunnel.remoteGateway];
    entry.transformSets = transformSetsOf(engine, tunnel.name, proposals);
    entry.saLifetimeSeconds = selectors[0]?.keyLifeSeconds ?? tunnel.keyLifeSeconds;
    entry.localIdentity = tunnel.localId;
    entry.ppk = tunnel.ppk;
    entry.acceptedPeerIdentities = acceptedIdentities(tunnel, identities);
    entry.ikeAuthentication = tunnel.authMethod === 'signature' ? 'signature' : 'pre-share';
    entry.requirePeerIdentity = tunnel.peerType === 'one';
    entry.trafficSelectors = selectorsOf(selectors[0]);
    if (selectors[0]?.pfs) entry.pfsGroup = `group${selectors[0].dhGroups[0] ?? 14}`;
    entry.ikeVersion = tunnel.ikeVersion;
    entry.exchangeMode = tunnel.ikeVersion === 1 ? tunnel.exchangeMode ?? 'main' : undefined;
    entry.requireXauth = tunnel.ikeVersion === 1 && XAUTH_SERVER_TYPES.includes(tunnel.xauthType ?? 'disable');
    entry.eapServer = eapServerFor(tunnel, identities);
    entry.ikev2ProfileName = tunnel.ikeVersion === 2 ? programIkev2(engine, tunnel) : undefined;

    if (tunnel.boundInterface.length > 0) {
      engine.applyCryptoMapToInterface(tunnel.boundInterface, cryptoMapName(tunnel.name));
    }

    if (requestsConfiguration(tunnel)) {
      engine.requestConfigFor(tunnel.remoteGateway, {
        wantAddress: true,
        identity: tunnel.authUser,
        credential: tunnel.authPassword,
      });
    }
  }
}

const XAUTH_SERVER_TYPES: readonly string[] = ['auto', 'pap', 'chap'];

function ikev2Encryption(cipher: string): string {
  if (cipher === 'aes128') return 'aes-cbc-128';
  if (cipher === 'aes192') return 'aes-cbc-192';
  if (cipher === 'aes256') return 'aes-cbc-256';
  if (cipher === 'aes128gcm') return 'aes-gcm-128';
  if (cipher === 'aes256gcm') return 'aes-gcm-256';
  return cipher;
}

function programIkev2(engine: IPSecEngine, tunnel: Phase1Tunnel): string {
  const name = cryptoMapName(tunnel.name);
  const proposal = engine.getOrCreateIKEv2Proposal(name);
  proposal.encryption = [...new Set(tunnel.proposals.map(entry => ikev2Encryption(entry.cipher)))];
  proposal.integrity = [...new Set(tunnel.proposals.map(entry => entry.integrity))];
  proposal.dhGroup = [...tunnel.dhGroups];
  engine.getOrCreateIKEv2Policy(name).proposalNames = [name];
  const keyring = engine.getOrCreateIKEv2Keyring(name);
  keyring.peers.clear();
  if (tunnel.authMethod !== 'signature' && tunnel.presharedKey.length > 0) {
    keyring.peers.set(name, { name, address: tunnel.remoteGateway, preSharedKey: tunnel.presharedKey });
  }
  const profile = engine.getOrCreateIKEv2Profile(name);
  profile.matchIdentityRemoteAddress = tunnel.remoteGateway;
  profile.keyringName = name;
  profile.lifetime = tunnel.keyLifeSeconds;
  profile.dpd = tunnel.dpd === 'disable' ? undefined : {
    interval: tunnel.dpdRetryIntervalSeconds, retry: tunnel.dpdRetryCount,
    mode: tunnel.dpd === 'on-idle' ? 'periodic' : 'on-demand',
  };
  return name;
}

function eapServerFor(
  tunnel: Phase1Tunnel, identities: IpsecIdentitySources | undefined,
): ((peerIdentity: string) => PeapMsChapV2InnerAuthServer) | undefined {
  const group = tunnel.authUserGroup;
  if (tunnel.ikeVersion !== 2 || tunnel.eap !== true || group === undefined || identities === undefined) return undefined;
  const lookup = (username: string) => {
    if (!identities.groupMembers(group).includes(username)) return undefined;
    const password = identities.mschapSecretOf?.(username);
    return password === undefined ? undefined : { username, password };
  };
  return (peerIdentity) => new PeapMsChapV2InnerAuthServer(lookup, identities.serverName?.() ?? '',
    tunnel.eapIdentity === 'send-request' ? undefined : peerIdentity);
}

function acceptedIdentities(
  tunnel: Phase1Tunnel, identities: IpsecIdentitySources | undefined,
): readonly string[] | undefined {
  if (tunnel.peerType === 'one') return tunnel.peerId ? [tunnel.peerId] : [];
  if (tunnel.peerType === 'dialup') {
    const group = tunnel.dialupGroup;
    if (!group) return [];
    return identities?.groupMembers(group) ?? [];
  }
  return undefined;
}

const ISAKMP_ENCRYPTION: Readonly<Record<string, string>> = Object.freeze({
  des: 'des',
  '3des': '3des',
  aes128: 'aes',
  aes192: 'aes 192',
  aes256: 'aes 256',
});

function ikeEncryption(proposal: IpsecProposal): string {
  return ISAKMP_ENCRYPTION[proposal.cipher] ?? proposal.cipher;
}

function programLiveness(engine: IPSecEngine, tunnels: IpsecTunnelTable): void {
  const declared = tunnels.all();
  const probing = declared.find(tunnel => tunnel.dpd !== 'disable');

  if (!probing) engine.clearDPD();
  else {
    engine.setDPD(probing.dpdRetryIntervalSeconds, probing.dpdRetryCount,
      probing.dpd === 'on-idle' ? 'periodic' : 'on-demand');
  }

  const traversal = declared.find(tunnel => tunnel.natTraversal !== 'enable');
  engine.setNatTraversalPolicy(traversal?.natTraversal ?? 'enable');
}

function programCertificateAuth(
  engine: IPSecEngine, tunnels: IpsecTunnelTable,
  certificates: CertificateStore, now?: () => number, peers?: PkiPeerStore,
  ocsp?: { readonly policy: OcspPolicyStore; readonly deps: OcspWireDeps },
): void {
  const signing = tunnels.all().find(tunnel => tunnel.authMethod === 'signature');
  const local = signing ? certificates.local(signing.certificate) : undefined;
  const trustAnchors = certificates.trustAnchors();

  if (!local) { engine.clearIkeCertAuth(); return; }

  engine.setIkeCertAuth({
    localCert: local.certificate,
    localKey: local.privateKey,
    trustAnchors,
    revocationCheck: 'none',
    clock: now,
    verifier: new CertificateVerifier({
      trustAnchors, revocationCheck: 'none', clock: now,
    }),
    peerAcceptable: (peerIp, cert) => {
      const ocspRefusal = (override: string, peerCert: X509Certificate): string | null => {
        if (!ocsp) return null;
        const issuer = certificates.authorityNames()
          .map(name => certificates.authority(name)?.certificate)
          .find(candidate => candidate !== undefined && candidate.subject === peerCert.issuer);
        const verdict = ocsp.policy.verdictFor(peerCert, issuer, trustAnchors, override, ocsp.deps);
        return 'reason' in verdict ? verdict.reason : null;
      };
      const restricting = tunnels.all().filter(tunnel => tunnel.authMethod === 'signature'
        && (tunnel.peerType === 'peer' || tunnel.peerType === 'peergrp')
        && (tunnel.remoteGateway === peerIp || tunnel.type === 'dynamic'));
      if (restricting.length === 0) return ocspRefusal('', cert);
      const issuerOf = (ca: string): string | undefined => certificates.authority(ca)?.certificate.subject;
      const matched = restricting.map(tunnel => peers?.acceptingPeer(
        tunnel.peerType === 'peer' ? tunnel.peerName : undefined,
        tunnel.peerType === 'peergrp' ? tunnel.peerGroupName : undefined, cert, issuerOf))
        .find(peer => peer !== undefined);
      return matched ? ocspRefusal(matched.ocspOverrideServer ?? '', cert) : 'Peer certificate not accepted';
    },
  });
}

export function bringUpTunnel(
  engine: IPSecEngine, tunnels: IpsecTunnelTable, name: string,
): boolean {
  const declared = tunnels.getPhase1(name);
  if (!declared) return false;

  programIpsecEngine(engine, tunnels);

  const entry = cryptoEntryFor(engine, name);
  if (entry && declared.boundInterface.length > 0) {
    engine.initiateTunnel(declared.remoteGateway, entry, declared.boundInterface);
  }

  const gatewayUp = engine.hasIkeSA(declared.remoteGateway);
  applyReceivedConfiguration(engine, tunnels, declared);
  const sas = engine.getIPSecSAs(declared.remoteGateway);
  if (sas.length === 0) {
    tunnels.markDown(name,
      failureReason(tunnels.selectorsOf(name).length > 0, gatewayUp));
    tunnels.markGateway(name, gatewayUp);
    return false;
  }

  tunnels.markUp(name, sas[0].natT === true);
  return true;
}

function failureReason(hasSelector: boolean, gatewayUp: boolean): string {
  if (!hasSelector) return 'no phase2 selector bound to this phase1';
  return gatewayUp ? 'no matching selector' : 'negotiation failed';
}

function applyReceivedConfiguration(
  engine: IPSecEngine, tunnels: IpsecTunnelTable, tunnel: Phase1Tunnel,
): void {
  if (!requestsConfiguration(tunnel)) return;
  const reply = engine.configReplyFor(tunnel.remoteGateway);
  if (!reply) return;
  tunnels.recordAssignment(tunnel.name, reply);
}
