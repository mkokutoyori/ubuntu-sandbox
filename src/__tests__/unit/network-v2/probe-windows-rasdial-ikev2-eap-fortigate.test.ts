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
 * Textes releves ensuite sur de vraies machines : la ligne vide et les trois lignes « For more help on this error: » (vpnusers.com
 * t=68272, erreur 734, bloc preformate ; Q&A Microsoft 2491728, erreur 623, qui donne aussi le texte anglais de 623) ; `rasdial` sans
 * argument, « No connections » (Stack Overflow 36451328) et « Connected to » suivi du nom (weblogs.asp.net/jongalloway) ;
 * `rasdial /disconnect` sans connexion, « No connections » puis « Command completed successfully. » (ru-sysadmins 2527926).
 *
 * Mesure avant correction : `rasdial` n'existait pas (« 'rasdial' is not recognized... »), Set-VpnConnectionIPsecConfiguration
 * n'existait pas, le moteur IKEv2 n'avait pas d'EAP et le FortiGate refusait `set eap`.
 *
 * Discrimine par `git stash` de src : 11 des 12 cas tombent. Le TEMOIN — le poste Windows joint l'interface WAN du FortiGate en
 * clair — passe des deux cotes et prouve que le laboratoire est sain. Le dernier cas date d'une mesure ulterieure (journal sans le nom
 * du compte refuse, InterfaceAlias « ppp0 ») ; il tombe sur le commit qui le precede. Les textes releves ensuite font tomber 5 cas
 * sur le commit qui les precede (691, 13868, 623, etat rendu sans argument, /disconnect sans connexion) ; les autres
 * passent des deux cotes : ils ne lisent pas ces textes.
 */
import { isIkeExchange } from '@/network/ipsec/exchange/IkeExchange';
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { wanPackets } from '@/__tests__/support/strongswanDialupLab';
import { fortigateEapDialupGateway } from '@/__tests__/support/fortigateEapDialupLab';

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
  const { fgt, lan, ca } = await fortigateEapDialupGateway({ eap: options.eap });
  const windows = new WindowsPC('windows-pc', 'POSTE-W', 200, 0);
  windows.setCurrentUser('marie');
  new Cable('wan').connect(fgt.getPort('port1')!, windows.getPort('eth0')!);
  await windows.executeCommand('netsh interface ip set address "Ethernet0" static 203.0.113.60 255.255.255.0 203.0.113.1');
  if (options.trustServer !== false) windows.addTrustedCertificateAuthority(ca.rootCertificate);
  await powershell(windows, 'Add-VpnConnection -Name "Siege" -ServerAddress "203.0.113.1" -TunnelType Ikev2 -AuthenticationMethod Eap -Force');
  if (options.policy !== null) await powershell(windows, options.policy ?? SECURE_POLICY);
  return { fgt, windows, lan };
}

const help = (code: number): string[] => [
  '', 'For more help on this error:', "        Type 'hh netcfg.chm'",
  `        In help, click Troubleshooting, then Error Messages, then ${code}`,
];

const status = async (pc: WindowsPC): Promise<string> =>
  /ConnectionStatus\s+:\s*(\w+)/.exec(await powershell(pc, 'Get-VpnConnection -Name "Siege"'))?.[1] ?? '';

const ikeSteps = (fgt: FortiGate): string[] => wanPackets(fgt)
  .map(packet => (packet.payload as { payload?: unknown } | undefined)?.payload)
  .filter(isIkeExchange)
  .map(message => (message.eap !== undefined ? 'eap' : `${message.kind}${message.number}`));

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
    expect(steps.slice(0, 3)).toEqual(['sa-init1', 'sa-init2', 'auth3']);
    expect(steps.filter(step => step === 'eap').length).toBeGreaterThanOrEqual(4);
    expect(steps.lastIndexOf('eap')).toBe(steps.length - 3);
    expect(steps.slice(-2).every(step => step.startsWith('auth'))).toBe(true);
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
      ...help(691),
    ].join('\n'));
    expect(await status(windows)).toBe('Disconnected');
    expect(await windows.executeCommand('ipconfig')).not.toContain('PPP adapter');
  });

  it('un certificat serveur dont l autorite n est pas de confiance rend l erreur 13801, sans qu aucune reponse EAP parte', async () => {
    const { fgt, windows } = await laboratory({ trustServer: false });
    expect(await windows.executeCommand('rasdial Siege marie.durand Direction2026!'))
      .toContain('Remote Access error 13801 - IKE authentication credentials are unacceptable.');
    expect(await status(windows)).toBe('Disconnected');
    const answeredByClient = wanPackets(fgt).filter(packet => packet.sourceIP.toString() === '203.0.113.60')
      .map(packet => (packet.payload as { payload?: { type?: string; step?: string } } | undefined)?.payload)
      .filter(message => message?.type === 'ike' && message.step === 'eap');
    expect(answeredByClient).toEqual([]);
  });

  it('la politique par defaut de Windows (DES3/SHA1/DH2) ne trouve pas la proposition du FortiGate : 13868', async () => {
    const { windows } = await laboratory({ policy: null });
    expect(await windows.executeCommand('rasdial Siege marie.durand Direction2026!')).toBe([
      'Connecting to Siege...',
      'Remote Access error 13868 - Policy match error.',
      ...help(13868),
    ].join('\n'));
  });

  it('rasdial Siege /d coupe la connexion : statut Disconnected et le LAN ne repond plus', async () => {
    const { windows } = await laboratory();
    await windows.executeCommand('rasdial Siege marie.durand Direction2026!');
    expect(await windows.executeCommand('rasdial Siege /d')).toBe('Command completed successfully.');
    expect(await status(windows)).toBe('Disconnected');
    expect(await windows.executeCommand('ping -n 1 192.168.10.10')).not.toContain('Reply from 192.168.10.10');
  });

  it('rasdial sans argument dit No connections, puis nomme la connexion etablie, puis No connections apres la coupure', async () => {
    const { windows } = await laboratory();
    const none = 'No connections\nCommand completed successfully.';
    expect(await windows.executeCommand('rasdial')).toBe(none);
    await windows.executeCommand('rasdial Siege marie.durand Direction2026!');
    expect(await windows.executeCommand('rasdial')).toBe('Connected to\nSiege\nCommand completed successfully.');
    await windows.executeCommand('rasdial siege /disconnect');
    expect(await windows.executeCommand('rasdial')).toBe(none);
  });

  it('/disconnect sans connexion etablie rend No connections, avec ou sans nom', async () => {
    const { windows } = await laboratory();
    for (const line of ['rasdial /disconnect', 'rasdial Siege /disconnect', 'rasdial /d']) {
      expect(await windows.executeCommand(line), line).toBe('No connections\nCommand completed successfully.');
    }
  });

  it('/disconnect sans nom coupe la connexion etablie', async () => {
    const { windows } = await laboratory();
    await windows.executeCommand('rasdial Siege marie.durand Direction2026!');
    expect(await windows.executeCommand('rasdial /disconnect')).toBe('Command completed successfully.');
    expect(await status(windows)).toBe('Disconnected');
  });

  it('une entree absente du carnet rend l erreur 623', async () => {
    const { windows } = await laboratory();
    expect(await windows.executeCommand('rasdial Inconnue marie.durand Direction2026!'))
      .toBe(['Remote Access error 623 - The system could not find the phone book entry for this connection.', ...help(623)].join('\n'));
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

  it('the gateway log names the refused account, and Get-NetRoute names the connection', async () => {
    const { fgt, windows } = await laboratory();
    await windows.executeCommand('rasdial Siege marie.durand mauvais');
    const refused = fgt.getLogStore().all().filter((record) => record.id === '0101037124');
    expect(refused.at(-1)?.fields.get('eapuser')).toBe('marie.durand');
    await windows.executeCommand('rasdial Siege marie.durand Direction2026!');
    const routes = await powershell(windows, 'Get-NetRoute -AddressFamily IPv4 | Format-Table DestinationPrefix, InterfaceAlias');
    expect(routes).toMatch(/\bSiege\b/);
    expect(routes).not.toContain('ppp0');
  });
});
