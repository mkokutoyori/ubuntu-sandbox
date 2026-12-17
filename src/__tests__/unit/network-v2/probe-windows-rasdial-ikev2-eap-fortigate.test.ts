/**
 * Le client VPN integre de Windows compose une connexion IKEv2 avec EAP-MSCHAPv2 vers un FortiGate, sur le fil, et la coupe.
 *
 * Autorites : learn.microsoft.com — rasdial (syntaxe, /domain, /phone, /disconnect, /d), transcription d'une connexion reussie
 * (Q&A 2431043 : « Connecting to X... », « Verifying username and password... », « Registering your computer on the network... »,
 * « Successfully connected to X. », « Command completed successfully. »), forme d'un echec (Q&A, capture allemande « RAS-Fehler 619 -
 * <texte> » : « Remote Access error <n> - <texte> »), catalogue des erreurs RAS de raserror.h (623, 691, 809, 868) et des erreurs
 * systeme 12000-15999 (13801 « IKE authentication credentials are unacceptable. », 13868 « Policy match error. »),
 * Set-VpnConnectionIPsecConfiguration (jeux Default/CustomPolicy, positions, objet -PassThru de l'exemple 1), « How to configure
 * cryptographic settings for IKEv2 VPN connections » (defaut DES3/SHA1/DH2, commande AES128/SHA256/Group14/PFS2048), Azure P2S
 * « ipconfig/all » (bloc « PPP adapter <nom>: », Description = nom, Physical Address vide, DHCP Enabled No, masque 255.255.255.255,
 * Default Gateway vide). FortiOS 7.6.7 CLI reference — `eap` « Enable/disable IKEv2 EAP authentication. » et `eap-identity`
 * use-id-payload|send-request. EAP-MSCHAPv2 : le moteur existant de src/network/radius/eaptls (authentification mutuelle RFC 2759).
 *
 * Mesure avant correction : `rasdial` n'existait pas (« 'rasdial' is not recognized... »), Set-VpnConnectionIPsecConfiguration
 * n'existait pas, le moteur IKEv2 n'avait pas d'EAP et le FortiGate refusait `set eap`.
 *
 * Discrimine par `git stash` de src : 11 des 12 cas tombent. Le TEMOIN — le poste Windows joint l'interface WAN du FortiGate en
 * clair — passe des deux cotes et prouve que le laboratoire est sain.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { certToPem } from '@/network/pki/pem';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { type, wanPackets } from '@/__tests__/support/strongswanDialupLab';
import { issue, flat, NOW } from './firewall/_fortiCertificateLab';

beforeEach(() => restoreProductionDefaults());

const SECURE_POLICY = 'Set-VpnConnectionIPsecConfiguration -ConnectionName "Siege" -AuthenticationTransformConstants SHA256128 '
  + '-CipherTransformConstants AES128 -DHGroup Group14 -EncryptionMethod AES128 -IntegrityCheckMethod SHA256 -PfsGroup PFS2048 -Force';

interface Lab {
  readonly fgt: FortiGate;
  readonly windows: WindowsPC;
  readonly lan: LinuxPC;
}

async function powershell(pc: WindowsPC, ...lines: string[]): Promise<string> {
  const shell = PowerShellSubShell.create(pc).subShell;
  const out: string[] = [];
  for (const line of lines) out.push((await shell.processLine(line)).output.join('\n'));
  return out.join('\n');
}

async function laboratory(options: { trustServer?: boolean; policy?: string | null; eap?: readonly string[] } = {}): Promise<Lab> {
  const ca = CertificateAuthority.generate('CN = Siege Root CA', { now: NOW - 86_400_000 });
  const server = issue(ca, 'CN = 203.0.113.1');
  const fgt = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0, { now: () => NOW });
  const lan = new LinuxPC('linux-pc', 'PC-LAN', -200, 0);
  const windows = new WindowsPC('windows-pc', 'POSTE-W', 200, 0);
  windows.setCurrentUser('marie');
  new Cable('lan').connect(lan.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('wan').connect(fgt.getPort('port1')!, windows.getPort('eth0')!);
  await type(lan, ['ip addr add 192.168.10.10/24 dev eth0', 'ip link set eth0 up', 'ip route add default via 192.168.10.1']);
  await windows.executeCommand('netsh interface ip set address "Ethernet0" static 203.0.113.60 255.255.255.0 203.0.113.1');
  await type(fgt, [
    'config system interface', 'edit port1', 'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config vpn certificate ca', 'edit "CA_Cert_1"', `set ca "${flat(certToPem(ca.rootCertificate))}"`, 'next', 'end',
    'config vpn certificate local', 'edit "FGT-VPN"', `set certificate "${server.certificate}"`,
    `set private-key "${server.privateKey}"`, 'next', 'end',
    'config user local', 'edit "marie.durand"', 'set type password', 'set passwd "Direction2026!"', 'set status enable', 'next', 'end',
    'config user group', 'edit "GRP-W"', 'set member "marie.durand"', 'next', 'end',
    'config firewall address', 'edit "NET-LAN"', 'set subnet 192.168.10.0 255.255.255.0', 'next',
    'edit "NET-VPN"', 'set subnet 192.168.200.0 255.255.255.0', 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "VPN-W"', 'set type dynamic', 'set interface "port1"', 'set ike-version 2',
    'set peertype any', 'set net-device disable', 'set mode-cfg enable', 'set authmethod signature', 'set certificate "FGT-VPN"',
    'set proposal aes128-sha256', 'set dhgrp 14', ...(options.eap ?? ['set eap enable', 'set eap-identity send-request']),
    'set authusrgrp "GRP-W"', 'set ipv4-start-ip 192.168.200.10', 'set ipv4-end-ip 192.168.200.50',
    'set ipv4-netmask 255.255.255.0', 'set ipv4-dns-server1 192.168.10.1', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "VPN-W-P2"', 'set phase1name "VPN-W"', 'set proposal aes128-sha256',
    'set pfs enable', 'set dhgrp 14', 'next', 'end',
    'config firewall policy', 'edit 40', 'set name "W-vers-LAN"', 'set srcintf "VPN-W"', 'set dstintf "port2"',
    'set srcaddr "NET-VPN"', 'set dstaddr "NET-LAN"', 'set groups "GRP-W"', 'set action accept', 'set schedule "always"',
    'set service "ALL"', 'next', 'end',
  ]);
  if (options.trustServer !== false) windows.addTrustedCertificateAuthority(ca.rootCertificate);
  await powershell(windows, 'Add-VpnConnection -Name "Siege" -ServerAddress "203.0.113.1" -TunnelType Ikev2 -AuthenticationMethod Eap -Force');
  if (options.policy !== null) await powershell(windows, options.policy ?? SECURE_POLICY);
  return { fgt, windows, lan };
}

const status = async (pc: WindowsPC): Promise<string> =>
  /ConnectionStatus\s+:\s*(\w+)/.exec(await powershell(pc, 'Get-VpnConnection -Name "Siege"'))?.[1] ?? '';

const ikeSteps = (fgt: FortiGate): string[] => wanPackets(fgt)
  .map(packet => (packet.payload as { payload?: { type?: string; step?: string } } | undefined)?.payload)
  .filter(message => message?.type === 'ike')
  .map(message => message?.step ?? '');

const espCount = (fgt: FortiGate): number => wanPackets(fgt).filter(packet => packet.protocol === 50).length;

describe('rasdial compose une connexion IKEv2 EAP-MSCHAPv2 vers un FortiGate', () => {
  it('TEMOIN — le poste Windows joint l interface WAN du FortiGate en clair', async () => {
    const { windows } = await laboratory({ policy: null });
    expect(await windows.executeCommand('ping -n 1 203.0.113.1')).toContain('Reply from 203.0.113.1');
  });

  it('rasdial rend la transcription Microsoft et Get-VpnConnection passe a Connected', async () => {
    const { windows } = await laboratory();
    expect(await windows.executeCommand('rasdial Siege marie.durand Direction2026!')).toBe([
      'Connecting to Siege...',
      'Verifying username and password...',
      'Registering your computer on the network...',
      'Successfully connected to Siege.',
      'Command completed successfully.',
    ].join('\n'));
    expect(await status(windows)).toBe('Connected');
  });

  it('les tours EAP traversent le fil entre l offre et l acceptation', async () => {
    const { fgt, windows } = await laboratory();
    await windows.executeCommand('rasdial Siege marie.durand Direction2026!');
    const steps = ikeSteps(fgt);
    expect(steps[0]).toBe('offer');
    expect(steps.filter(step => step === 'eap').length).toBeGreaterThanOrEqual(4);
    expect(steps.lastIndexOf('eap')).toBeLessThan(steps.indexOf('accept'));
  });

  it('le LAN derriere le FortiGate repond par le tunnel, et seul de l ESP traverse le WAN', async () => {
    const { fgt, windows } = await laboratory();
    await windows.executeCommand('rasdial Siege marie.durand Direction2026!');
    const before = espCount(fgt);
    expect(await windows.executeCommand('ping -n 2 192.168.10.10')).toContain('Reply from 192.168.10.10');
    expect(espCount(fgt) - before).toBeGreaterThanOrEqual(4);
    const clearToLan = wanPackets(fgt).filter(packet => packet.destinationIP.toString() === '192.168.10.10');
    expect(clearToLan).toEqual([]);
  });

  it('en tunnel partage, seule la route ajoutee au profil passe par le tunnel', async () => {
    const { fgt, windows } = await laboratory();
    await powershell(windows, 'Set-VpnConnection -Name "Siege" -SplitTunneling $true',
      'Add-VpnConnectionRoute -ConnectionName "Siege" -DestinationPrefix 192.168.10.0/24');
    await windows.executeCommand('rasdial Siege marie.durand Direction2026!');
    const before = espCount(fgt);
    expect(await windows.executeCommand('ping -n 1 192.168.10.10')).toContain('Reply from 192.168.10.10');
    expect(espCount(fgt) - before).toBeGreaterThanOrEqual(2);
    const routes = await windows.executeCommand('route print -4');
    expect(routes).toMatch(/192\.168\.10\.0\s+255\.255\.255\.0\s+On-link\s+192\.168\.200\.\d+/);
    expect(routes).not.toMatch(/0\.0\.0\.0\s+0\.0\.0\.0\s+On-link/);
  });

  it('ipconfig /all montre l adaptateur PPP de la connexion avec l adresse du pool', async () => {
    const { windows } = await laboratory();
    await windows.executeCommand('rasdial Siege marie.durand Direction2026!');
    const out = await windows.executeCommand('ipconfig /all');
    const block = out.slice(out.indexOf('PPP adapter Siege:'));
    expect(block).toContain('PPP adapter Siege:');
    expect(block).toMatch(/Description \. \. \. \. \. \. \. \. \. \. \. : Siege\n/);
    expect(block).toMatch(/Physical Address\. \. \. \. \. \. \. \. \. :\n/);
    expect(block).toMatch(/IPv4 Address\. \. \. \. \. \. \. \. \. \. \. : 192\.168\.200\.\d+\(Preferred\)/);
    expect(block).toContain('Subnet Mask . . . . . . . . . . . : 255.255.255.255');
  });

  it('un mot de passe faux rend l erreur 691 du catalogue RAS et ne connecte rien', async () => {
    const { windows } = await laboratory();
    expect(await windows.executeCommand('rasdial Siege marie.durand mauvais')).toBe([
      'Connecting to Siege...',
      'Verifying username and password...',
      'Remote Access error 691 - Access denied because the user name, password, or both is not valid on the domain.',
    ].join('\n'));
    expect(await status(windows)).toBe('Disconnected');
    expect(await windows.executeCommand('ipconfig')).not.toContain('PPP adapter');
  });

  it('un certificat serveur dont l autorite n est pas de confiance rend l erreur 13801', async () => {
    const { windows } = await laboratory({ trustServer: false });
    expect(await windows.executeCommand('rasdial Siege marie.durand Direction2026!'))
      .toContain('Remote Access error 13801 - IKE authentication credentials are unacceptable.');
    expect(await status(windows)).toBe('Disconnected');
  });

  it('la politique par defaut de Windows (DES3/SHA1/DH2) ne trouve pas la proposition du FortiGate : 13868', async () => {
    const { windows } = await laboratory({ policy: null });
    expect(await windows.executeCommand('rasdial Siege marie.durand Direction2026!')).toBe([
      'Connecting to Siege...',
      'Remote Access error 13868 - Policy match error.',
    ].join('\n'));
  });

  it('rasdial Siege /d coupe la connexion : statut Disconnected et le LAN ne repond plus', async () => {
    const { windows } = await laboratory();
    await windows.executeCommand('rasdial Siege marie.durand Direction2026!');
    expect(await windows.executeCommand('rasdial Siege /d')).toBe('Command completed successfully.');
    expect(await status(windows)).toBe('Disconnected');
    expect(await windows.executeCommand('ping -n 1 192.168.10.10')).not.toContain('Reply from 192.168.10.10');
  });

  it('une entree absente du carnet rend l erreur 623', async () => {
    const { windows } = await laboratory();
    expect(await windows.executeCommand('rasdial Inconnue marie.durand Direction2026!'))
      .toBe('Remote Access error 623 - Cannot find the specified phone book entry.');
  });

  it('Set-VpnConnectionIPsecConfiguration -PassThru rend l objet de l exemple 1', async () => {
    const { windows } = await laboratory({ policy: null });
    const out = await powershell(windows, 'Set-VpnConnectionIPsecConfiguration -ConnectionName "Siege" -AuthenticationTransformConstants None '
      + '-CipherTransformConstants AES256 -EncryptionMethod AES256 -IntegrityCheckMethod SHA384 -PfsGroup None -DHGroup ECP384 -PassThru -Force');
    expect(out.split('\n').map(line => line.trimEnd()).filter(line => line.length > 0)).toEqual([
      'AuthenticationTransformConstants : None',
      'CipherTransformConstants         : AES256',
      'DHGroup                          : ECP384',
      'IntegrityCheckMethod             : SHA384',
      'PfsGroup                         : None',
      'EncryptionMethod                 : AES256',
    ]);
  });
});
