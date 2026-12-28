/**
 * Probe: what the exercises of the Windows Server book type about accounts, text files and certificate files.
 *
 * References (rule 8): PowerShell v7.6.0, src/Microsoft.PowerShell.Security/security/CertificateCommands.cs (GetPfxCertificateCommand) and
 * resources/CertificateCommands.resx for the messages; FileSystemContentStream.cs, Write(IList), for an array inside the pipeline;
 * Get-LocalUser page of Microsoft.PowerShell.LocalAccounts; the "Password must meet complexity requirements" page for the full name.
 *
 * Measured before the change: `Get-PfxCertificate` was not recognized; `"a",$lines | Set-Content` joined $lines on one line; a renamed
 * account went to the end of `Get-LocalUser`; `net user x word /add /fullname:"Paul Garnier"` accepted a password that holds the name.
 *
 * Discrimination (the production files of bd31551ad put back): 7 of 7 cases fall. Each case holds its own witness (a file that is found, a name
 * that is accepted).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

let shell: PowerShellSubShell;

beforeEach(() => {
  const server = new WindowsServer('windows-server', 'PC1');
  server.powerOn();
  shell = PowerShellSubShell.create(server).subShell;
});

async function type(line: string): Promise<string> {
  const { output } = await shell.processLine(line);
  return output.join('\n').trim();
}

const EXPORTED = 'C:\\Users\\Public\\pc1.cer';

async function exportCertificate(): Promise<string> {
  await type('$c = New-SelfSignedCertificate -DnsName PC1 -CertStoreLocation Cert:\\LocalMachine\\My');
  await type(`Export-Certificate -Cert $c -FilePath ${EXPORTED} | Out-Null`);
  return type('$c.Thumbprint');
}

describe('text and accounts', () => {
  it('an array sent as one pipeline object is written line by line', async () => {
    await type('$old = "one","two"');
    await type('"zero",$old | Set-Content C:\\Users\\Public\\t.txt');
    expect(await type('Get-Content C:\\Users\\Public\\t.txt')).toBe('zero\none\ntwo');
    await type('"three",$old | Add-Content C:\\Users\\Public\\t.txt');
    expect(await type('(Get-Content C:\\Users\\Public\\t.txt).Count')).toBe('6');
  });

  it('accounts and groups are listed by name, a renamed one included', async () => {
    await type('net user zoe Str0ng-Pass-word /add');
    await type('net user bob Str0ng-Pass-word /add');
    await type('Rename-LocalUser zoe aaron');
    const users = (await type('(Get-LocalUser).Name')).split('\n');
    expect(users).toContain('aaron');
    expect(users).toEqual([...users].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
    const groups = (await type('(Get-LocalGroup).Name')).split('\n');
    expect(groups).toEqual([...groups].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
  });

  it('net user /add judges the password against the full name typed on the same line', async () => {
    await type('secedit /export /cfg C:\\Users\\Public\\p.inf');
    await type("(Get-Content C:\\Users\\Public\\p.inf) -replace 'PasswordComplexity = 0','PasswordComplexity = 1' | Set-Content C:\\Users\\Public\\p.inf");
    await type('secedit /configure /db C:\\Users\\Public\\p.sdb /cfg C:\\Users\\Public\\p.inf /areas SECURITYPOLICY');
    expect(await type('net user cobaye garnier-au-balcon-7 /add /fullname:"Paul Garnier"')).toContain('NET HELPMSG 2245');
    expect(await type('net user cobaye garnier-au-balcon-7 /add /fullname:"Jean Petit"')).toContain('completed successfully');
    expect(await type('(Get-LocalUser cobaye).FullName')).toBe('Jean Petit');
  });
});

describe('Get-PfxCertificate', () => {
  it('reads a certificate file without putting it in a store', async () => {
    const thumbprint = await exportCertificate();
    expect(await type(`(Get-PfxCertificate ${EXPORTED}).Thumbprint`)).toBe(thumbprint);
    expect(await type(`(Get-PfxCertificate -LiteralPath ${EXPORTED}).HasPrivateKey`)).toBe('False');
    expect(await type(`Get-ChildItem Cert:\\LocalMachine\\Root | Where-Object Thumbprint -eq ${thumbprint}`)).toBe('');
  });

  it('takes a wildcard and the files of the pipeline', async () => {
    const thumbprint = await exportCertificate();
    expect(await type('(Get-PfxCertificate C:\\Users\\Public\\*.cer).Thumbprint')).toBe(thumbprint);
    expect(await type('(Get-ChildItem C:\\Users\\Public\\pc1.cer | Get-PfxCertificate).Thumbprint')).toBe(thumbprint);
  });

  it('says which file is missing, or that none was found', async () => {
    await exportCertificate();
    expect(await type('Get-PfxCertificate C:\\absent.cer')).toContain('Command cannot find any of the specified files.');
    const mixed = await type(`Get-PfxCertificate ${EXPORTED},C:\\absent.cer`);
    expect(mixed).toContain('CN=PC1');
    expect(mixed).toContain('The following file could not be found: C:\\absent.cer.');
  });

  it('refuses a file that holds no certificate', async () => {
    await type('Set-Content C:\\Users\\Public\\note.cer "bonjour"');
    expect(await type('Get-PfxCertificate C:\\Users\\Public\\note.cer')).toMatch(/^Get-PfxCertificate: Cannot find the requested object\.$/m);
  });
});
