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
import type { IPkiProvider, StoredCertificateInfo } from '@/powershell/providers/PSProviders';
import { certificateProviderPath, parseCertificatePath } from '@/network/devices/windows/PSCertificatePaths';
import { expandPathSpec, itemObject, pathItemOf } from './PathCmdlets';
import { certificateObject } from './CertificateObject';
import { securePasswordOf } from './SecurePassword';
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
  readonly pipelineByValue = 'Cert';
  readonly aliases = [] as const;
  readonly parameters = ['Cert', 'FilePath', 'Type', 'NoClobber', 'Force', 'WhatIf'] as const;
  readonly switchParameters = ['NoClobber', 'Force'] as const;
  readonly parameterValues = { FilePath: 'path' } as const;

  execute(ctx: CmdletContext): PSValue {
    const pki = requirePki(ctx, 'Export-Certificate');
    const fs = ctx.providers.filesystem;
    const source = ctx.named['cert'] ?? ctx.positional[0] ?? null;
    const typedPath = psValueToString(ctx.named['filepath'] ?? '');
    if (source === null || typedPath === '') {
      throw new PSRuntimeError(`Cannot process command because of one or more missing mandatory parameters: ${source === null ? 'Cert' : 'FilePath'}.`);
    }
    const type = psValueToString(ctx.named['type'] ?? 'CERT').toUpperCase();
    if (!EXPORT_TYPES.includes(type)) {
      throw new PSRuntimeError(`Cannot bind parameter 'Type'. Cannot convert value "${type}" to type "Microsoft.CertificateServices.Commands.CertType".`);
    }
    if (type !== 'CERT') throw new PSRuntimeError(`The certificate type ${type} is not written by this simulator; use -Type CERT.`);
    const thumbprint = thumbprintNamedBy(source);
    const text = thumbprint === '' ? null : pki.exportCertificate(thumbprint);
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
const INTERMEDIATE_STORE = 'cert:\\localmachine\\ca';
const DISALLOWED_STORE = 'cert:\\localmachine\\disallowed';
const STORES_WITHOUT_KEYS: Readonly<Record<string, { readonly name: string; readonly add: (pki: IPkiProvider, text: string) => StoredCertificateInfo | null }>> = {
  [ROOT_STORE]: { name: 'Root', add: (pki, text) => pki.trustRootCertificate(text) },
  [INTERMEDIATE_STORE]: { name: 'CA', add: (pki, text) => pki.addIntermediateCertificate(text) },
  [DISALLOWED_STORE]: { name: 'Disallowed', add: (pki, text) => pki.disallowCertificate(text) },
};
const PERSONAL_STORE = 'cert:\\localmachine\\my';

const thumbprintNamedBy = (source: PSValue): string => typeof source === 'string'
  ? parseCertificatePath(source).thumbprint ?? ''
  : psValueToString((source as Record<string, PSValue>).Thumbprint ?? '');

const storePathOf = (value: PSValue | undefined): string => psValueToString(value ?? '').replace(/\\+$/, '').toLowerCase();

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
    const wanted = storePathOf(ctx.named['certstorelocation']);
    const destination = STORES_WITHOUT_KEYS[wanted];
    if (destination === undefined) {
      ctx.emitError(`Import-Certificate : The certificate store '${store || 'Cert:\\CurrentUser\\My'}' cannot receive a certificate without a private key in this simulator; use -CertStoreLocation Cert:\\LocalMachine\\Root, Cert:\\LocalMachine\\CA or Cert:\\LocalMachine\\Disallowed.`);
      return null;
    }
    let text: string;
    try {
      text = ctx.providers.filesystem.readFile(filePath);
    } catch {
      ctx.emitError(`Import-Certificate : Cannot find path '${filePath}' because it does not exist.`);
      return null;
    }
    const imported = destination.add(pki, text);
    if (imported === null) {
      ctx.emitError(`Import-Certificate : The file '${filePath}' does not contain a certificate.`);
      return null;
    }
    return certificateObject(imported, certificateProviderPath('LocalMachine', destination.name));
  }
}

const CHAIN_OPTIONS = ['BuildChain', 'EndEntityCertOnly'];

export class ExportPfxCertificateCmdlet implements ICmdlet {
  readonly name = 'export-pfxcertificate';
  readonly displayName = 'Export-PfxCertificate';
  readonly pipelineByValue = 'Cert';
  readonly aliases = [] as const;
  readonly parameters = ['Cert', 'FilePath', 'Password', 'ChainOption', 'NoClobber', 'Force', 'WhatIf'] as const;
  readonly switchParameters = ['NoClobber', 'Force'] as const;
  readonly parameterValues = { FilePath: 'path' } as const;

  execute(ctx: CmdletContext): PSValue {
    const pki = requirePki(ctx, 'Export-PfxCertificate');
    const fs = ctx.providers.filesystem;
    const source = ctx.named['cert'] ?? null;
    const typed = psValueToString(ctx.named['filepath'] ?? ctx.positional[0] ?? '');
    const password = securePasswordOf(ctx, 'password');
    if (source === null || typed === '') {
      throw new PSRuntimeError(`Cannot process command because of one or more missing mandatory parameters: ${source === null ? 'Cert' : 'FilePath'}.`);
    }
    if (password === undefined) throw new PSRuntimeError('Either the -ProtectTo parameter or -Password parameter, or both, must be specified.');
    const chain = psValueToString(ctx.named['chainoption'] ?? 'BuildChain');
    if (!CHAIN_OPTIONS.some((option) => option.toLowerCase() === chain.toLowerCase())) {
      throw new PSRuntimeError(`Cannot bind parameter 'ChainOption'. Cannot convert value "${chain}" to type "Microsoft.CertificateServices.Commands.ExportChainOption".`);
    }
    const thumbprint = thumbprintNamedBy(source);
    const exported = pki.exportPfx(thumbprint, password, chain.toLowerCase() === 'buildchain');
    if ('refused' in exported) {
      throw new PSRuntimeError(exported.refused === 'not-exportable'
        ? 'Cannot export non-exportable private key.'
        : 'Cannot find the requested object. 0x80092009 (-2146885623 CRYPT_E_NO_MATCH)');
    }
    const path = fs.normalizePath(ctx.runtime.locations.resolve(typed) ?? typed, fs.getCwd());
    if (fs.exists(path) && ctx.named['noclobber'] === true) throw new PSRuntimeError('The file exists. 0x80070050 (WIN32: 80 ERROR_FILE_EXISTS)');
    if (!ctx.shouldProcess(`Item: ${thumbprint} Destination: ${path}`, 'Export certificate')) return null;
    fs.writeFile(path, exported.content);
    return itemObject(fs, path);
  }
}

export class ImportPfxCertificateCmdlet implements ICmdlet {
  readonly name = 'import-pfxcertificate';
  readonly displayName = 'Import-PfxCertificate';
  readonly aliases = [] as const;
  readonly parameters = ['FilePath', 'CertStoreLocation', 'Password', 'Exportable'] as const;
  readonly switchParameters = ['Exportable'] as const;
  readonly parameterValues = { FilePath: 'path' } as const;

  execute(ctx: CmdletContext): PSValue {
    const pki = requirePki(ctx, 'Import-PfxCertificate');
    const fs = ctx.providers.filesystem;
    const typed = psValueToString(ctx.named['filepath'] ?? ctx.positional[0] ?? '');
    if (typed === '') throw new PSRuntimeError('Cannot process command because of one or more missing mandatory parameters: FilePath.');
    const store = ctx.named['certstorelocation'] ?? ctx.positional[1];
    if (storePathOf(store) !== PERSONAL_STORE) {
      throw new PSRuntimeError(`The certificate store '${psValueToString(store ?? '')}' cannot receive a private key in this simulator; use -CertStoreLocation Cert:\\LocalMachine\\My.`);
    }
    const path = fs.normalizePath(ctx.runtime.locations.resolve(typed) ?? typed, fs.getCwd());
    if (!fs.exists(path)) throw new PSRuntimeError('The PFX file could not be found.');
    const imported = pki.importPfx(fs.readFile(path), securePasswordOf(ctx, 'password') ?? '', ctx.named['exportable'] === true);
    if ('refused' in imported) {
      throw new PSRuntimeError(imported.refused === 'bad-password'
        ? 'The PFX file you are trying to import requires either a different password or membership in an Active Directory principal to which it is protected.'
        : 'Cannot find the requested object. 0x80092009 (-2146885623 CRYPT_E_NO_MATCH)');
    }
    const shown = imported.certificates.map((info) => certificateObject(info, certificateProviderPath('LocalMachine', 'My')));
    return shown.length === 1 ? shown[0] : (shown as unknown as PSValue);
  }
}
