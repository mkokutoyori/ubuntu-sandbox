/**
 * Les applets du module VpnClient lisent et ecrivent UN carnet par machine et rendent ce que la documentation Microsoft montre.
 *
 * Autorite : learn.microsoft.com, module VpnClient (Add/Get/Set/Remove-VpnConnection, Add/Remove-VpnConnectionRoute) : jeux de
 * parametres, valeurs admises (TunnelType Pptp|L2tp|Sstp|Ikev2|Automatic, AuthenticationMethod Pap|Chap|MSChapv2|Eap|MachineCertificate,
 * EncryptionLevel NoEncryption|Optional|Required|Maximum|Custom), objet VpnConnection des exemples de Get-VpnConnection (16 proprietes,
 * dans cet ordre), avertissement de l'exemple 2 de Set-VpnConnection, objet route des exemples d'Add-VpnConnectionRoute. Les textes
 * d'erreur viennent du catalogue Microsoft des erreurs RAS (623 « The system could not find the phone book entry for this connection. ») et des erreurs
 * systeme (183 « Cannot create a file when that file already exists. ») : le libelle propre du fournisseur CIM n'est pas atteignable.
 *
 * Mesure avant correction : l'objet n'avait que 7 proprietes et -PassThru ne rendait rien ; une valeur hors liste etait stockee ;
 * un second Add du meme nom ecrasait le premier ; un seul carnet melait profils personnels et -AllUserConnection ; les messages
 * etaient inventes ; Connect-VpnConnection et Disconnect-VpnConnection, absentes de Windows, existaient et « connectaient » sans
 * une trame.
 *
 * Discrimine par `git stash` de src : 8 des 9 cas tombent. Le TEMOIN — Add-VpnConnection puis Get-VpnConnection liste le nom et le
 * serveur — passe des deux cotes et prouve que le shell et le magasin repondent.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

beforeEach(() => restoreProductionDefaults());

function machine(): WindowsPC {
  const pc = new WindowsPC('windows-pc', 'WIN-VPN');
  pc.setCurrentUser('Administrator');
  return pc;
}

async function run(pc: WindowsPC, ...lines: string[]): Promise<string> {
  const shell = PowerShellSubShell.create(pc).subShell;
  const out: string[] = [];
  for (const line of lines) out.push((await shell.processLine(line)).output.join('\n'));
  return out.join('\n');
}

const fields = (text: string): string[] => text.split('\n').map(line => /^(\w+)\s+: ?(.*)$/.exec(line)).filter(match => match !== null)
  .map(match => `${match![1]}=${match![2].trim()}`);

describe('VpnClient suit la documentation', () => {
  it('TEMOIN — Add-VpnConnection puis Get-VpnConnection liste le nom et le serveur', async () => {
    const pc = machine();
    const out = await run(pc, 'Add-VpnConnection -Name CorpVpn -ServerAddress "vpn.example.com"', 'Get-VpnConnection');
    expect(out).toContain('CorpVpn');
    expect(out).toContain('vpn.example.com');
  });

  it('-PassThru rend les 16 proprietes documentees, dans l ordre, avec les valeurs par defaut de l exemple 1', async () => {
    const out = await run(machine(), 'Add-VpnConnection -Name "Test1" -ServerAddress "10.1.1.1" -PassThru');
    expect(fields(out).filter(field => !field.startsWith('Guid='))).toEqual([
      'Name=Test1', 'ServerAddress=10.1.1.1', 'AllUserConnection=False', 'TunnelType=Automatic',
      'AuthenticationMethod={MsChapv2}', 'EncryptionLevel=Required', 'L2tpIPsecAuth=Certificate', 'UseWinlogonCredential=False',
      'EapConfigXmlStream=', 'ConnectionStatus=Disconnected', 'NapState=NotConnected', 'RememberCredential=False',
      'SplitTunneling=False', 'DnsSuffix=', 'IdleDisconnectSeconds=0',
    ]);
    expect(out).toMatch(/^Guid\s+: \{[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\}$/m);
  });

  it('l exemple 3 (L2TP, PSK, EAP, carnet global) rend Psk et #document, et le carnet global est distinct du carnet personnel', async () => {
    const pc = machine();
    const added = await run(pc, 'Add-VpnConnection -Name "Test4" -ServerAddress "10.1.1.1" -TunnelType "L2tp" -EncryptionLevel "Required" '
      + '-AuthenticationMethod Eap -SplitTunneling -AllUserConnection -L2tpPsk "password" -Force -RememberCredential -PassThru');
    expect(fields(added)).toEqual(expect.arrayContaining(['AllUserConnection=True', 'AuthenticationMethod={Eap}', 'L2tpIPsecAuth=Psk',
      'EapConfigXmlStream=#document', 'RememberCredential=True', 'SplitTunneling=True']));
    expect(await run(pc, 'Get-VpnConnection')).not.toContain('Test4');
    expect(await run(pc, 'Get-VpnConnection -AllUserConnection')).toContain('Test4');
  });

  it('Set-VpnConnection en Pap avec chiffrement rend l avertissement documente', async () => {
    const pc = machine();
    await run(pc, 'Add-VpnConnection -Name "Test3" -ServerAddress "10.1.1.1" -AllUserConnection');
    const out = await run(pc, 'Set-VpnConnection -Name "Test3" -AllUserConnection -TunnelType "L2tp" -EncryptionLevel "Optional" '
      + '-AuthenticationMethod Pap -SplitTunneling $False -RememberCredential $False -PassThru');
    expect(out).toContain('WARNING: The currently selected encryption level requires EAP or MS-CHAPv2 logon security methods. '
      + 'Data encryption will not occur for Pap or Chap.');
    expect(fields(out)).toEqual(expect.arrayContaining(['AuthenticationMethod={Pap}', 'EncryptionLevel=Optional', 'TunnelType=L2tp']));
  });

  it('une valeur hors de la liste documentee est refusee par ValidateSet', async () => {
    const pc = machine();
    const out = await run(pc, 'Add-VpnConnection -Name "T2" -ServerAddress "10.1.1.1" -TunnelType Gre', 'Get-VpnConnection');
    expect(out).toContain(`Cannot validate argument on parameter 'TunnelType'. The argument "Gre" does not belong to the set `
      + '"Pptp,L2tp,Sstp,Ikev2,Automatic"');
    expect(out).not.toContain('T2');
  });

  it('un profil absent est signale par l erreur RAS 623', async () => {
    expect(await run(machine(), 'Get-VpnConnection -Name Nope')).toContain('Get-VpnConnection: The system could not find the phone book entry for this connection.');
  });

  it('un second Add du meme nom est refuse et ne remplace pas le premier', async () => {
    const pc = machine();
    const out = await run(pc, 'Add-VpnConnection -Name "Test1" -ServerAddress "10.1.1.1"', 'Add-VpnConnection -Name "Test1" -ServerAddress "10.9.9.9"',
      'Get-VpnConnection -Name Test1');
    expect(out).toContain('Add-VpnConnection: Cannot create a file when that file already exists.');
    expect(out).not.toContain('10.9.9.9');
  });

  it('Connect-VpnConnection n existe pas dans Windows', async () => {
    const pc = machine();
    const out = await run(pc, 'Add-VpnConnection -Name "Test1" -ServerAddress "10.1.1.1"', 'Connect-VpnConnection -Name Test1');
    expect(out).toContain("The term 'Connect-VpnConnection' is not recognized");
  });

  it('Add-VpnConnectionRoute -PassThru rend l objet route de la documentation', async () => {
    const pc = machine();
    const out = await run(pc, 'Add-VpnConnection -Name "Contoso" -ServerAddress "10.1.1.1"',
      'Add-VpnConnectionRoute -ConnectionName "Contoso" -DestinationPrefix "176.16.0.0/16" -PassThru');
    expect(fields(out)).toEqual(['DestinationPrefix=176.16.0.0/16', 'InterfaceIndex=', 'InterfaceAlias=Contoso', 'AddressFamily=IPv4',
      'NextHop=0.0.0.0', 'Publish=0', 'RouteMetric=1', 'PolicyStore=']);
  });
});
