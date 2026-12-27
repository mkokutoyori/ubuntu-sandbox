/**
 * PkiCmdlets — the minimal personal-certificate-store surface
 * (PRD-Windows-Server-Advanced.md §5 P14): `New-SelfSignedCertificate`,
 * for a working TLS binding without needing AD CS (§5 P13) installed.
 * Available on every Windows host (client or server) — the PKI client
 * module ships on every SKU.
 */

import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { IPkiProvider } from '@/powershell/providers/PSProviders';
import { certificateProviderPath, parseCertificatePath } from '@/network/devices/windows/PSCertificatePaths';
import { expandPathSpec, itemObject, pathItemOf } from './PathCmdlets';
import { certificateObject } from './CertificateObject';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';

function requirePki(ctx: CmdletContext, cmdletName: string): IPkiProvider {
  if (!ctx.providers.pki) {
    throw new PSRuntimeError(commandNotFoundMessage(cmdletName));
  }
  return ctx.providers.pki;
}

const EKU_OIDS: Readonly<Record<string, string>> = {
  '1.3.6.1.5.5.7.3.1': 'serverAuth', '1.3.6.1.5.5.7.3.2': 'clientAuth',
  '1.3.6.1.5.5.7.3.3': 'codeSigning', '1.3.6.1.5.5.7.3.4': 'emailProtection',
};

function extendedKeyUsageOf(ctx: CmdletContext): readonly string[] | null | 'refused' {
  const raw = ctx.named['textextension'];
  if (raw === undefined) return null;
  const usages: string[] = [];
  for (const entry of (Array.isArray(raw) ? raw : [raw]).map(psValueToString)) {
    const match = /^2\.5\.29\.37=\{text\}(.*)$/.exec(entry.trim());
    const names = match === null ? null : match[1].split(',').map((oid) => EKU_OIDS[oid.trim()]);
    if (names === null || names.some((name) => name === undefined)) {
      ctx.emitError(`New-SelfSignedCertificate : The extension '${entry}' is not evaluated by this simulator: only 2.5.29.37 (extended key usage) with the server, client, code signing and email protection purposes is.`);
      return 'refused';
    }
    usages.push(...names);
  }
  return usages;
}

export class NewSelfSignedCertificateCmdlet implements ICmdlet {
  readonly name = 'new-selfsignedcertificate';
  readonly aliases = [] as const;
  readonly parameters = ['DnsName', 'CertStoreLocation', 'TextExtension'] as const;

  execute(ctx: CmdletContext): PSValue {
    const pki = requirePki(ctx, 'New-SelfSignedCertificate');
    const asked = ctx.named['dnsname'] ?? ctx.positional[0] ?? [];
    const dnsNames = (Array.isArray(asked) ? asked : [asked]).map(name => psValueToString(name)).filter(name => name !== '');
    if (dnsNames.length === 0) {
      ctx.emitError('New-SelfSignedCertificate : Cannot process command because of one or more missing mandatory parameters: DnsName.');
      return null;
    }
    const usage = extendedKeyUsageOf(ctx);
    if (usage === 'refused') return null;
    return certificateObject(pki.newSelfSignedCertificate(dnsNames, usage ?? undefined), certificateProviderPath('LocalMachine', 'My'));
  }
}

const EXPORT_TYPES = ['CERT', 'P7B', 'SST'];

export class ExportCertificateCmdlet implements ICmdlet {
  readonly name = 'export-certificate';
  readonly displayName = 'Export-Certificate';
  readonly aliases = [] as const;
  readonly parameters = ['Cert', 'FilePath', 'Type', 'NoClobber', 'Force', 'WhatIf'] as const;
  readonly switchParameters = ['NoClobber', 'Force'] as const;
  readonly parameterValues = { FilePath: 'path' } as const;

  execute(ctx: CmdletContext): PSValue {
    const pki = requirePki(ctx, 'Export-Certificate');
    const fs = ctx.providers.filesystem;
    const source = ctx.named['cert'] ?? ctx.pipeInput ?? ctx.positional[0] ?? null;
    const typedPath = psValueToString(ctx.named['filepath'] ?? '');
    if (source === null || typedPath === '') {
      throw new PSRuntimeError(`Cannot process command because of one or more missing mandatory parameters: ${source === null ? 'Cert' : 'FilePath'}.`);
    }
    const type = psValueToString(ctx.named['type'] ?? 'CERT').toUpperCase();
    if (!EXPORT_TYPES.includes(type)) {
      throw new PSRuntimeError(`Cannot bind parameter 'Type'. Cannot convert value "${type}" to type "Microsoft.CertificateServices.Commands.CertType".`);
    }
    if (type !== 'CERT') throw new PSRuntimeError(`The certificate type ${type} is not written by this simulator; use -Type CERT.`);
    const thumbprint = typeof source === 'string'
      ? parseCertificatePath(source).thumbprint
      : psValueToString((source as Record<string, PSValue>).Thumbprint ?? '');
    const text = thumbprint === null || thumbprint === '' ? null : pki.exportCertificate(thumbprint);
    if (text === null) throw new PSRuntimeError('Cannot find the requested object. 0x80092009 (-2146885623 CRYPT_E_NO_MATCH)');
    const path = fs.normalizePath(ctx.runtime.locations.resolve(typedPath) ?? typedPath, fs.getCwd());
    if (fs.exists(path) && ctx.named['noclobber'] === true) {
      throw new PSRuntimeError('The file exists. 0x80070050 (WIN32: 80 ERROR_FILE_EXISTS)');
    }
    if (!ctx.shouldProcess(`Item: ${thumbprint} Destination: ${path}`, 'Export certificate')) return null;
    fs.writeFile(path, text);
    return itemObject(fs, path);
  }
}

const NO_SUCH_CERTIFICATE_OBJECT = 'Cannot find the requested object.';

export class GetPfxCertificateCmdlet implements ICmdlet {
  readonly name = 'get-pfxcertificate';
  readonly displayName = 'Get-PfxCertificate';
  readonly aliases = [] as const;
  readonly parameters = ['FilePath', 'LiteralPath', 'Password', 'NoPromptForPassword'] as const;
  readonly switchParameters = ['NoPromptForPassword'] as const;
  readonly parameterValues = { FilePath: 'path', LiteralPath: 'path' } as const;

  execute(ctx: CmdletContext): PSValue {
    const pki = requirePki(ctx, 'Get-PfxCertificate');
    const fs = ctx.providers.filesystem;
    const literal = ctx.named['literalpath'];
    const asked = literal ?? ctx.named['filepath'] ?? ctx.positional[0] ?? ctx.pipeInput ?? null;
    if (asked === null) throw new PSRuntimeError('Cannot process command because of one or more missing mandatory parameters: FilePath.');
    const typed = (Array.isArray(asked) ? asked : [asked]).map(pathItemOf);
    const located = typed.map((path) => {
      const absolute = fs.normalizePath(ctx.runtime.locations.resolve(path) ?? path, fs.getCwd());
      const found = literal === undefined ? expandPathSpec(fs, absolute) : [absolute];
      return { path, files: found.filter(file => fs.exists(file) && !fs.isDirectory(file)) };
    });
    const missing = located.filter(({ files }) => files.length === 0);
    if (missing.length === located.length) throw new PSRuntimeError('Command cannot find any of the specified files.');
    const read = located.flatMap(({ files }) => files).flatMap((file) => {
      const certificate = pki.readCertificate(fs.readFile(file));
      if (certificate === null) ctx.emitError(NO_SUCH_CERTIFICATE_OBJECT);
      return certificate === null ? [] : [certificateObject(certificate)];
    });
    for (const { path } of missing) ctx.emitError(`The following file could not be found: ${path}.`);
    return read.length === 1 ? read[0] : (read as unknown as PSValue);
  }
}

const ROOT_STORE = 'cert:\\localmachine\\root';

export class ImportCertificateCmdlet implements ICmdlet {
  readonly name = 'import-certificate';
  readonly aliases = [] as const;
  readonly parameters = ['FilePath', 'CertStoreLocation'] as const;

  execute(ctx: CmdletContext): PSValue {
    const pki = requirePki(ctx, 'Import-Certificate');
    const filePath = psValueToString(ctx.named['filepath'] ?? ctx.positional[0] ?? '');
    if (!filePath) {
      ctx.emitError('Import-Certificate : Cannot process command because of one or more missing mandatory parameters: FilePath.');
      return null;
    }
    const store = psValueToString(ctx.named['certstorelocation'] ?? '');
    if (store.replace(/\\+$/, '').toLowerCase() !== ROOT_STORE) {
      ctx.emitError(`Import-Certificate : The certificate store '${store || 'Cert:\\CurrentUser\\My'}' cannot receive a certificate without a private key in this simulator; use -CertStoreLocation Cert:\\LocalMachine\\Root.`);
      return null;
    }
    let text: string;
    try {
      text = ctx.providers.filesystem.readFile(filePath);
    } catch {
      ctx.emitError(`Import-Certificate : Cannot find path '${filePath}' because it does not exist.`);
      return null;
    }
    const imported = pki.trustRootCertificate(text);
    if (imported === null) {
      ctx.emitError(`Import-Certificate : The file '${filePath}' does not contain a certificate.`);
      return null;
    }
    return certificateObject(imported, certificateProviderPath('LocalMachine', 'Root'));
  }
}
