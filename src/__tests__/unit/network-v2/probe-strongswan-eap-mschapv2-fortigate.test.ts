/**
 * Un poste Linux sous strongSwan 5.9.5 compose une connexion IKEv2 `leftauth=eap-mschapv2` / `rightauth=pubkey` vers un FortiGate
 * `set eap enable` qui s'authentifie par certificat.
 *
 * Autorite : la source de strongSwan 5.9.5 (pas `master`) — libcharon/sa/ikev2/authenticators/eap_authenticator.c (« server
 * requested %N (id 0x%02X), sending '%Y' », « server requested %N authentication (id 0x%02X) », « EAP method %N succeeded,
 * %sMSK established », « authentication of '%Y' (myself) with %N », « authentication of '%Y' with %N successful »),
 * pubkey_authenticator.c (« authentication of '%Y' with %N successful » pour AUTH_RSA, « no trusted %N public key found for
 * '%Y' »), libstrongswan/credentials/credential_manager.c (« using certificate », « using trusted ca certificate », « reached
 * self-signed root ca with a path length of %d », « no issuer certificate found for », « issuer is »), revocation_validator.c
 * (« checking certificate status of », « certificate status is not available »), ike_cert_pre.c (« received end entity cert »),
 * ike_auth.c (`require_strict` : l'identite est controlee des que la ronde du serveur est faite, donc AVANT l'EAP ;
 * « selected peer config '%s' unacceptable: constraint checking failed », « no alternative config found »), auth_cfg.c
 * (« constraint check failed: identity '%Y' required »), plugins/eap_mschapv2/eap_mschapv2.c (« EAP-MS-CHAPv2 succeeded: '%s' »,
 * « EAP-MS-CHAPv2 failed with error %N: '%s' » ; le message M= est decoupe aux espaces, seul son premier mot reste ; « no EAP key
 * found for hosts '%Y' - '%Y' »), plugins/stroke/stroke_list.c (« uses EAP_MSCHAPV2 authentication with EAP identity '%Y' »).
 *
 * Mesure avant correction : `leftauth=eap-mschapv2` s'arretait sur « configuration uses unsupported authentication » faute d'EAP
 * dans charon, `/etc/ipsec.d/cacerts` n'etait pas lu et `ipsec rereadcacerts` ne faisait rien ; le moteur presentait le
 * certificat du serveur APRES l'EAP, si bien qu'un client envoyait sa reponse MSCHAPv2 a un serveur qu'il n'avait pas encore
 * authentifie.
 *
 * Discrimine par `git stash` de src : 7 des 8 cas tombent. Le TEMOIN — le poste joint l'interface WAN du FortiGate en clair —
 * passe des deux cotes et prouve que le laboratoire est sain.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { certToPem } from '@/network/pki/pem';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { type, wanPackets } from '@/__tests__/support/strongswanDialupLab';
import { fortigateEapDialupGateway, EAP_PASSWORD } from '@/__tests__/support/fortigateEapDialupLab';

beforeEach(() => restoreProductionDefaults());

const conn = (rightid: string | null): string[] => [
  'conn siege',
  '    keyexchange=ikev2',
  '    left=%defaultroute',
  '    leftsourceip=%config',
  '    leftauth=eap-mschapv2',
  '    eap_identity=marie.durand',
  '    right=203.0.113.1',
  ...(rightid === null ? [] : [`    rightid="${rightid}"`]),
  '    rightauth=pubkey',
  '    rightsubnet=192.168.10.0/24',
  '    ike=aes128-sha256-modp2048!',
  '    esp=aes128-sha256-modp2048!',
  '    auto=add',
];

interface Lab {
  readonly fgt: FortiGate;
  readonly laptop: LinuxPC;
}

async function laboratory(options: {
  rightid?: string | null; password?: string | null; installCa?: boolean; rereadCa?: boolean;
} = {}): Promise<Lab> {
  const { fgt, ca } = await fortigateEapDialupGateway();
  const laptop = new LinuxPC('linux-pc', 'PORTABLE', 200, 0);
  new Cable('wan').connect(fgt.getPort('port1')!, laptop.getPort('eth0')!);
  await type(laptop, ['sudo ip addr add 203.0.113.50/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 203.0.113.1',
    'sudo apt install -y strongswan']);
  const text = conn(options.rightid === undefined ? 'CN=203.0.113.1' : options.rightid).join('\n');
  const password = options.password === undefined ? EAP_PASSWORD : options.password;
  await type(laptop, [
    `printf '${text.replace(/%/g, '%%')}\\n' | sudo tee -a /etc/ipsec.conf`,
    ...(password === null ? [] : [`printf 'marie.durand : EAP "${password}"\\n' | sudo tee -a /etc/ipsec.secrets`]),
    'sudo ipsec reload',
  ]);
  if (options.installCa !== false) {
    const pem = certToPem(ca.rootCertificate).trim().split('\n').map(line => `'${line}'`).join(' ');
    await type(laptop, [`printf '%s\\n' ${pem} | sudo tee /etc/ipsec.d/cacerts/siege-ca.pem`]);
    if (options.rereadCa !== false) await type(laptop, ['sudo ipsec rereadcacerts']);
  }
  return { fgt, laptop };
}

const clientEapRounds = (fgt: FortiGate): number => wanPackets(fgt)
  .filter(packet => packet.sourceIP.toString() === '203.0.113.50')
  .map(packet => (packet.payload as { payload?: { type?: string; step?: string } } | undefined)?.payload)
  .filter(message => message?.type === 'ike' && message.step === 'eap').length;

const espCount = (fgt: FortiGate): number => wanPackets(fgt).filter(packet => packet.protocol === 50).length;

const SERVER_TRUSTED = [
  'received end entity cert "CN=203.0.113.1"',
  '  using certificate "CN=203.0.113.1"',
  '  using trusted ca certificate "CN=Siege Root CA"',
  'checking certificate status of "CN=203.0.113.1"',
  'certificate status is not available',
  '  reached self-signed root ca with a path length of 0',
  "authentication of 'CN=203.0.113.1' with RSA signature successful",
];

describe('strongSwan compose IKEv2 EAP-MSCHAPv2 vers un FortiGate qui signe', () => {
  it('TEMOIN — le poste joint l interface WAN du FortiGate en clair', async () => {
    const { laptop } = await laboratory();
    expect(await laptop.executeCommand('ping -c 1 203.0.113.1')).toContain('1 received');
  });

  it('ipsec up verifie le certificat du serveur, mene l EAP et etablit l IKE_SA avec l identite DN du serveur', async () => {
    const { laptop } = await laboratory();
    const lines = (await laptop.executeCommand('sudo ipsec up siege')).split('\n');
    const start = lines.indexOf('received end entity cert "CN=203.0.113.1"');
    expect(lines.slice(start, start + 14)).toEqual([
      ...SERVER_TRUSTED,
      "server requested EAP_IDENTITY (id 0x01), sending 'marie.durand'",
      'server requested EAP_MSCHAPV2 authentication (id 0x02)',
      "EAP-MS-CHAPv2 succeeded: 'Authentication'",
      'EAP method EAP_MSCHAPV2 succeeded, MSK established',
      "authentication of '203.0.113.50' (myself) with EAP",
      "authentication of 'CN=203.0.113.1' with EAP successful",
      'IKE_SA siege[1] established between 203.0.113.50[203.0.113.50]...203.0.113.1[CN=203.0.113.1]',
    ]);
    expect(lines).toContain("connection 'siege' established successfully");
  });

  it('le LAN repond par le tunnel, chiffre en ESP sur le WAN', async () => {
    const { fgt, laptop } = await laboratory();
    await laptop.executeCommand('sudo ipsec up siege');
    const before = espCount(fgt);
    expect(await laptop.executeCommand('ping -c 2 192.168.10.10')).toContain('2 received');
    expect(espCount(fgt) - before).toBeGreaterThanOrEqual(4);
  });

  it('un mot de passe faux rend l erreur MSCHAPv2 (premier mot du message M=) et la connexion echoue', async () => {
    const { laptop } = await laboratory({ password: 'mauvais' });
    const out = await laptop.executeCommand('sudo ipsec up siege');
    expect(out).toContain("EAP-MS-CHAPv2 failed with error ERROR_AUTHENTICATION_FAILURE: 'Authentication'\nEAP_MSCHAPV2 method failed");
    expect(out).toContain("establishing connection 'siege' failed");
  });

  it('sans l autorite dans cacerts, le serveur n est pas authentifie et aucune reponse EAP ne part', async () => {
    const { fgt, laptop } = await laboratory({ installCa: false });
    const out = await laptop.executeCommand('sudo ipsec up siege');
    expect(out).toContain([
      'received end entity cert "CN=203.0.113.1"',
      '  using certificate "CN=203.0.113.1"',
      'no issuer certificate found for "CN=203.0.113.1"',
      '  issuer is "CN=Siege Root CA"',
      "no trusted RSA public key found for 'CN=203.0.113.1'",
    ].join('\n'));
    expect(out).not.toContain('server requested EAP_IDENTITY');
    expect(clientEapRounds(fgt)).toBe(0);
  });

  it('une autorite deposee apres le demarrage ne sert qu apres ipsec rereadcacerts', async () => {
    const { laptop } = await laboratory({ rereadCa: false });
    expect(await laptop.executeCommand('sudo ipsec up siege')).toContain('no issuer certificate found for "CN=203.0.113.1"');
    await laptop.executeCommand('sudo ipsec rereadcacerts');
    expect(await laptop.executeCommand('sudo ipsec up siege')).toContain("connection 'siege' established successfully");
  });

  it('sans rightid, l identite exigee est l adresse du serveur : la contrainte echoue avant l EAP', async () => {
    const { fgt, laptop } = await laboratory({ rightid: null });
    const out = await laptop.executeCommand('sudo ipsec up siege');
    expect(out).toContain([
      ...SERVER_TRUSTED,
      "constraint check failed: identity '203.0.113.1' required ",
      "selected peer config 'siege' unacceptable: constraint checking failed",
      'no alternative config found',
    ].join('\n'));
    expect(clientEapRounds(fgt)).toBe(0);
  });

  it('sans secret EAP, le defi MSCHAPv2 n est pas repondu et statusall decrit la ronde EAP', async () => {
    const { laptop } = await laboratory({ password: null });
    expect(await laptop.executeCommand('sudo ipsec up siege'))
      .toContain("no EAP key found for hosts 'marie.durand' - 'CN=203.0.113.1'\nEAP_MSCHAPV2 method failed");
    const status = await laptop.executeCommand('sudo ipsec statusall siege');
    expect(status).toContain("uses EAP_MSCHAPV2 authentication with EAP identity 'marie.durand'");
    expect(status).toContain('       siege:   remote: [CN=203.0.113.1] uses public key authentication');
  });
});
