/**
 * Le carnet VPN de Windows survit a l'export puis a l'import de la topologie, comme le fichier rasphone.pbk survit a l'arret d'un
 * vrai poste.
 *
 * Mesure avant correction, dans le lab du chapitre 16 du livre FortiGate : apres Add-VpnConnection puis export et import,
 * `Get-VpnConnection -Name Siege` repondait « The system could not find the phone book entry for this connection. » — le profil cree par le lecteur
 * disparaissait au premier enregistrement du lab, alors que le magasin de certificats racine, lui, revenait.
 *
 * Discrimine par `git stash` de src : 4 des 6 cas tombent. Passent des deux cotes : le TEMOIN (le profil est lu avant l'export,
 * preuve que le shell et le carnet repondent) et le TEMOIN de l'autorite de certification racine, deja exportee, qui prouve que
 * l'aller-retour lui-meme fonctionne.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { certToPem } from '@/network/pki/pem';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import type { Equipment } from '@/network/equipment/Equipment';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

beforeEach(() => restoreProductionDefaults());

async function run(pc: WindowsPC, ...lines: string[]): Promise<string> {
  const shell = PowerShellSubShell.create(pc).subShell;
  const out: string[] = [];
  for (const line of lines) out.push((await shell.processLine(line)).output.join('\n'));
  return out.join('\n');
}

function machine(): WindowsPC {
  const pc = new WindowsPC('windows-pc', 'PORTABLE-WIN');
  pc.setCurrentUser('Administrator');
  return pc;
}

async function roundTrip(pc: WindowsPC): Promise<WindowsPC> {
  const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map<string, Equipment>([[pc.getId(), pc]]), [])));
  const imported = await importTopology(saved);
  const copy = [...imported.deviceInstances.values()][0] as WindowsPC;
  copy.setCurrentUser('Administrator');
  return copy;
}

const SIEGE = 'Add-VpnConnection -Name "Siege" -ServerAddress "203.0.113.2" -TunnelType Ikev2 -AuthenticationMethod Eap '
  + '-EncryptionLevel Required -SplitTunneling -Force';

describe('Le carnet VPN de Windows survit a l export', () => {
  it('TEMOIN — avant l export, Get-VpnConnection lit le profil', async () => {
    const pc = machine();
    expect(await run(pc, SIEGE, 'Get-VpnConnection -Name Siege')).toContain('203.0.113.2');
  });

  it('TEMOIN — l autorite racine importee revient apres l import', async () => {
    const pc = machine();
    const ca = CertificateAuthority.generate('CN = Brumevent Root', { now: Date.now() - 86_400_000 });
    await run(pc, `Set-Content -Path C:\\Users\\Public\\ca.crt -Value @'\n${certToPem(ca.rootCertificate)}\n'@`,
      'Import-Certificate -FilePath C:\\Users\\Public\\ca.crt -CertStoreLocation Cert:\\LocalMachine\\Root');
    const copy = await roundTrip(pc);
    expect(pc.getTrustedCertificateAuthorities()).toHaveLength(1);
    expect(copy.getTrustedCertificateAuthorities()).toHaveLength(1);
  });

  it('le profil personnel revient avec son serveur, son tunnel, son GUID et le tunnel partage', async () => {
    const pc = machine();
    await run(pc, SIEGE);
    const before = await run(pc, 'Get-VpnConnection -Name Siege');
    const copy = await roundTrip(pc);
    const after = await run(copy, 'Get-VpnConnection -Name Siege');
    expect(after).not.toContain('The system could not find the phone book entry for this connection.');
    expect(after).toBe(before);
  });

  it('les routes ajoutees au profil reviennent et restent des prefixes analyses', async () => {
    const pc = machine();
    await run(pc, SIEGE, 'Add-VpnConnectionRoute -ConnectionName Siege -DestinationPrefix 192.168.10.0/24');
    const copy = await roundTrip(pc);
    const entry = copy.vpnPhonebook.find({ allUserConnection: false, user: 'Administrator' }, 'Siege');
    expect(entry?.routes.map(route => route.destination)).toEqual([{ family: 'IPv4', text: '192.168.10.0/24', prefixLength: 24 }]);
  });

  it('la politique IPsec personnalisee revient', async () => {
    const pc = machine();
    await run(pc, SIEGE, 'Set-VpnConnectionIPsecConfiguration -ConnectionName Siege -AuthenticationTransformConstants SHA256128 '
      + '-CipherTransformConstants AES256 -DHGroup Group14 -EncryptionMethod AES256 -IntegrityCheckMethod SHA256 -PfsGroup None -Force');
    const copy = await roundTrip(pc);
    const entry = copy.vpnPhonebook.find({ allUserConnection: false, user: 'Administrator' }, 'Siege');
    expect(entry?.ipsecPolicy).toEqual({
      authenticationTransformConstants: 'SHA256128', cipherTransformConstants: 'AES256', dhGroup: 'Group14',
      encryptionMethod: 'AES256', integrityCheckMethod: 'SHA256', pfsGroup: 'None',
    });
  });

  it('le carnet global reste global et le carnet personnel reste personnel', async () => {
    const pc = machine();
    await run(pc, 'Add-VpnConnection -Name Commun -ServerAddress 203.0.113.2 -AllUserConnection', SIEGE);
    const copy = await roundTrip(pc);
    const personal = await run(copy, 'Get-VpnConnection');
    const global = await run(copy, 'Get-VpnConnection -AllUserConnection');
    expect(personal).toContain('Siege');
    expect(personal).not.toContain('Commun');
    expect(global).toContain('Commun');
    expect(global).not.toContain('Siege');
  });
});
