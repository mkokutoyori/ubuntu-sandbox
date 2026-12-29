/**
 * AD CS and the certificate files of Windows, against what a real server prints.
 *
 * MEASURED before the fix: `Install-AdcsCertificationAuthority` ignored -CAType and always made its own root, so a
 * Windows authority could not be placed under an existing one; `certreq` had neither -new, -accept nor -retrieve;
 * `certutil` had neither -addstore, -installcert nor -resubmit; Export-PfxCertificate and Import-PfxCertificate did
 * not exist; every private key of the store was exportable.
 *
 * Texts: Microsoft Learn (certreq, certutil, Install-AdcsCertificationAuthority, Export-PfxCertificate) and public
 * captures, among them krestfield/docs `issuing-subca-from-microsoftca.md` for « Certificate request is pending:
 * Taken Under Submission (0) ». The words of the refusal of an enterprise authority outside a domain could not be
 * sourced: only the condition is documented, and only the condition is checked here.
 *
 * Every case falls before the fix. The witness inside each is a real OpenSSL-side object: the parent authority and the
 * path validator are the ones of pki/, not of the Windows role.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { certToPem, fileTextToCert, pemToCsr } from '@/network/pki/pem';
import { isSelfSigned, signCertificate } from '@/network/pki/X509Certificate';

const DAY = 86_400_000;
const POLICY = String.raw`[NewRequest]
Subject = "CN=caisse.combelune.example"
KeyLength = 2048
KeyAlgorithm = RSA
MachineKeySet = TRUE
Exportable = %EXPORTABLE%
RequestType = PKCS10
[Extensions]
2.5.29.17 = "{text}"
_continue_ = "dns=caisse.combelune.example&"`;

beforeEach(() => { EquipmentRegistry.getInstance().clear(); });

const shellOf = (server: WindowsServer) => {
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server).subShell;
  return async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');
};

async function authority(type: string) {
  const server = new WindowsServer('CA1');
  const ps = shellOf(server);
  await ps('Install-WindowsFeature ADCS-Cert-Authority');
  return { server, ps, installed: await ps(`Install-AdcsCertificationAuthority -CAType ${type} -CACommonName "Combelune W1" -OutputCertRequestFile C:\\w1.req -Force`) };
}

const textOf = (server: WindowsServer, path: string): string => server.getFileSystem().readFile(path).content ?? '';
const putPolicy = (server: WindowsServer, exportable: boolean): void => {
  server.getFileSystem().createFile('C:\\d.inf', POLICY.replace('%EXPORTABLE%', String(exportable).toUpperCase()));
};

describe('an authority installed under another one', () => {
  it('waits for its certificate, refuses an unknown root, then serves', async () => {
    const { server, ps, installed } = await authority('StandaloneSubordinateCa');
    expect(installed.replace(/\s+/g, ' ')).toContain('installation is incomplete');
    const request = pemToCsr(textOf(server, 'C:\\w1.req'))!;
    expect(request.extensions?.basicConstraints?.cA).toBe(true);
    expect(await ps('certutil -resubmit 1')).toContain('FAILED');

    const now = server.simulatedDate().getTime();
    const root = CertificateAuthority.generate('CN=Racine', { now });
    const signed = signCertificate({
      version: 3, serialNumber: '0a01', subject: request.subject, issuer: 'CN=Racine', notBefore: now, notAfter: now + 1000 * DAY,
      publicKey: request.publicKey, signatureAlgorithm: root.rootCertificate.signatureAlgorithm, extensions: request.extensions,
    }, root.signingKey);
    server.getFileSystem().createFile('C:\\w1.crt', certToPem(signed));
    server.getFileSystem().createFile('C:\\r.crt', certToPem(root.rootCertificate));
    expect(await ps('certutil -installcert C:\\w1.crt')).toContain('CERT_E_UNTRUSTEDROOT');
    expect(await ps('certutil -addstore Root C:\\r.crt')).toContain('Certificate "Racine" added to store.');
    expect(await ps('certutil -installcert C:\\w1.crt')).toContain('-installCert command completed successfully.');
    expect(server.getAdcsRole()!.getCaCertificate()!.issuer).toBe('CN=Racine');
  });

  it('an enterprise authority is refused outside a domain, a standalone one is not', async () => {
    const enterprise = await authority('EnterpriseRootCa');
    expect(enterprise.server.getAdcsRole()!.isInstalled()).toBe(false);
    const standalone = await authority('StandaloneRootCa');
    expect(standalone.server.getAdcsRole()!.isInstalled()).toBe(true);
    expect(isSelfSigned(standalone.server.getAdcsRole()!.getCaCertificate()!)).toBe(true);
  });
});

describe('a request file at a standalone authority', () => {
  it('stays pending until a person issues it, also through a save, and is then installed with its key', async () => {
    const { server, ps } = await authority('StandaloneRootCa');
    putPolicy(server, false);
    expect(await ps('certreq -new C:\\d.inf C:\\d.req')).toContain('CertReq: Request Created');
    expect(await ps('certreq -submit C:\\d.req C:\\d.cer')).toMatch(/RequestId: 1\s+RequestId: "1"\s+Certificate request is pending: Taken Under Submission \(0\)/);
    expect(textOf(server, 'C:\\d.cer')).toBe('');

    const saved = exportTopology('lab', new Map([[server.getId(), server]]), []);
    const back = await importTopology(JSON.parse(JSON.stringify(saved)));
    const reopened = [...back.deviceInstances.values()][0] as WindowsServer;
    const again = shellOf(reopened);
    expect(await again('certreq -retrieve 1 C:\\d.cer')).toContain('Taken Under Submission');
    expect(await again('certutil -resubmit 1')).toContain('-resubmit command completed successfully.');
    expect(await again('certreq -retrieve 1 C:\\d.cer')).toContain('Certificate retrieved(Issued) Issued');
    const certificate = fileTextToCert(textOf(reopened, 'C:\\d.cer'))!;
    expect(certificate.extensions?.subjectAltName).toContain('DNS:caisse.combelune.example');
    reopened.addTrustedCertificateAuthority(reopened.getAdcsRole()!.getCaCertificate()!);
    expect(await again('certreq -accept C:\\d.cer')).toContain('Installed Certificate:');
    expect(await again('(Get-ChildItem Cert:\\LocalMachine\\My).HasPrivateKey')).toContain('True');
    expect(await again("Get-ChildItem Cert:\\LocalMachine\\My | Export-PfxCertificate -FilePath C:\\x.pfx -Password (ConvertTo-SecureString 'x' -AsPlainText -Force)"))
      .toContain('Cannot export non-exportable private key.');
  });
});

describe('a PFX file', () => {
  it('carries an exportable key to another machine, and only with its password', async () => {
    const source = new WindowsServer('SRV1');
    const ps = shellOf(source);
    await ps('New-SelfSignedCertificate -DnsName caisse.combelune.example -CertStoreLocation Cert:\\LocalMachine\\My');
    await ps("$mdp = ConvertTo-SecureString 'genepi' -AsPlainText -Force");
    await ps('Get-ChildItem Cert:\\LocalMachine\\My | Export-PfxCertificate -FilePath C:\\x.pfx -Password $mdp');
    expect(await ps('Get-ChildItem Cert:\\LocalMachine\\My | Export-Certificate -FilePath C:\\x.cer')).toContain('x.cer');
    const target = new WindowsServer('SRV2');
    target.getFileSystem().createFile('C:\\x.pfx', textOf(source, 'C:\\x.pfx'));
    const there = shellOf(target);
    const load = (password: string) => there(`Import-PfxCertificate -FilePath C:\\x.pfx -CertStoreLocation Cert:\\LocalMachine\\My -Password (ConvertTo-SecureString '${password}' -AsPlainText -Force)`);
    expect(await load('faux')).toContain('requires either a different password');
    expect(target.getCertStore().list()).toHaveLength(0);
    await load('genepi');
    expect(target.getCertStore().list()[0].serialNumber).toBe(source.getCertStore().list()[0].serialNumber);
    expect(await there('Get-ChildItem Cert:\\LocalMachine\\My | Export-PfxCertificate -FilePath C:\\y.pfx -Password (ConvertTo-SecureString "x" -AsPlainText -Force)'))
      .toContain('Cannot export non-exportable private key.');
  });
});
