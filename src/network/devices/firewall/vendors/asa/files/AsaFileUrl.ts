import { isValidIPv6 } from '@/network/core/ip';

export const REMOTE_SCHEMES = ['tftp', 'ftp', 'http', 'https', 'scp', 'smb'] as const;
export type RemoteScheme = typeof REMOTE_SCHEMES[number];

export interface RemoteFile {
  readonly scheme: RemoteScheme;
  readonly host: string;
  readonly path: string;
  readonly port?: number;
  readonly user?: string;
  readonly password?: string;
  readonly nameif?: string;
  readonly ascii?: boolean;
  readonly active?: boolean;
}

export interface DefaultTftpServer { readonly nameif: string; readonly host: string; readonly path: string }

const REMOTE = /^(tftp|ftp|https?|scp|smb):(.*)$/i;
const AUTHORITY = /^(?:([^:@/]+)(?::([^@/]*))?@)?(\[[^\]]+\]|[^:/@[\]]*)(?::(\d{1,5}))?(?:\/(.*))?$/;
const TRANSFER_TYPES: Readonly<Record<string, Pick<RemoteFile, 'ascii' | 'active'>>> = Object.freeze({
  ap: { ascii: true }, an: { ascii: true, active: true }, ip: {}, in: { active: true },
});
const TAKES_INTERFACE: readonly RemoteScheme[] = ['tftp', 'scp'];
const KEEPS_ROOT: readonly RemoteScheme[] = ['ftp', 'scp'];
const LAST_PORT = 65535;

export function isRemoteUrl(typed: string): boolean { return REMOTE.test(typed); }

export function parseRemoteFile(typed: string, standard?: DefaultTftpServer): RemoteFile | undefined {
  const [, name, after] = REMOTE.exec(typed) ?? [];
  if (name === undefined) return undefined;
  const scheme = name.toLowerCase() as RemoteScheme;
  const [located, ...options] = after.split(';');
  const settings = optionsOf(scheme, options);
  if (settings === undefined) return undefined;
  if (scheme === 'tftp' && standard !== undefined && !/^(?:\/\/)?[^/]/.test(located)) {
    return { scheme, host: standard.host, path: located.replace(/^\/+/, '') || standard.path, nameif: standard.nameif, ...settings };
  }
  const [, user, password, bracketed = '', port, path = ''] = AUTHORITY.exec(located.replace(/^\/\//, '')) ?? [];
  const host = bracketed.replace(/^\[|\]$/g, '');
  if (bracketed.startsWith('[') && !isValidIPv6(host)) return undefined;
  if (port !== undefined && (Number(port) < 1 || Number(port) > LAST_PORT)) return undefined;
  if (host === '' && (user !== undefined || path !== '')) return undefined;
  if (host === '' && !/^\/{0,2}$/.test(located)) return undefined;
  return {
    scheme, host, path: KEEPS_ROOT.includes(scheme) ? path : path.replace(/^\/+/, ''), ...settings,
    ...(port === undefined ? {} : { port: Number(port) }), ...(user === undefined ? {} : { user }), ...(password === undefined ? {} : { password }),
  };
}

function optionsOf(scheme: RemoteScheme, options: readonly string[]): Partial<RemoteFile> | undefined {
  if (options.length === 0) return {};
  const [key, value] = options[0].split('=');
  if (options.length > 1 || value === undefined || value === '') return undefined;
  if (key === 'int' && TAKES_INTERFACE.includes(scheme)) return { nameif: value };
  return key === 'type' && scheme === 'ftp' ? TRANSFER_TYPES[value] : undefined;
}

function transferTypeOf({ ascii, active }: RemoteFile): string {
  if (ascii === true) return active === true ? ';type=an' : ';type=ap';
  return active === true ? ';type=in' : '';
}

export function shownUrl(file: RemoteFile): string {
  const host = file.host.includes(':') ? `[${file.host}]` : file.host;
  return `${file.scheme}://${host}${file.port === undefined ? '' : `:${file.port}`}/${file.path}`;
}

export function typedUrl(file: RemoteFile): string {
  const url = shownUrl(file).replace('://', `://${file.user === undefined ? '' : `${file.user}@`}`);
  return `${url}${file.nameif === undefined ? '' : `;int=${file.nameif}`}${transferTypeOf(file)}`;
}

export function fileNameOf(path: string): string { return path.slice(path.lastIndexOf('/') + 1); }
