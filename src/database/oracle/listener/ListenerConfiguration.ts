import { IPAddress } from '@/network/core/types';
import { ORACLE_CONFIG } from '../OracleConfig';
import { netParameter, readNetParameters, withoutBlanks } from '@/network/oracle-net/NetParameterFile';
import { findBalancedGroups, readKeyword } from '@/network/oracle-net/wire/ConnectDescriptor';

export const DEFAULT_LISTENER = 'LISTENER';
export const LISTENER_PARAMETER_FILE = `${ORACLE_CONFIG.HOME}/network/admin/listener.ora`;

const LOOPBACK = '127.0.0.1';
const EVERY_ADDRESS = '0.0.0.0';

export interface ListenerParameterFile {
  readonly path: string;
  readonly content: string | null;
}

export interface ListenerEndpoint {
  readonly host: string;
  readonly port: number;
}

export function sameListener(one: string, other: string): boolean {
  return one.toUpperCase() === other.toUpperCase();
}

export function listenerAddresses(file: ListenerParameterFile, name: string): string[] | null {
  const entry = file.content === null ? undefined : netParameter(file.content, name);
  if (entry === undefined || !entry.value.startsWith('(')) {
    return sameListener(name, DEFAULT_LISTENER) ? [`(ADDRESS=(PROTOCOL=tcp)(HOST=)(PORT=${ORACLE_CONFIG.PORT}))`] : null;
  }
  return findBalancedGroups(entry.value, 'ADDRESS').map((address) => `(DESCRIPTION=(${withoutBlanks(address)}))`);
}

export function listenerEndpoint(file: ListenerParameterFile, name: string): ListenerEndpoint | null {
  const tcp = (listenerAddresses(file, name) ?? []).find((address) => /^tcp$/i.test(readKeyword(address, 'PROTOCOL') ?? ''));
  if (tcp === undefined) return null;
  const port = Number.parseInt(readKeyword(tcp, 'PORT') ?? '', 10);
  const host = readKeyword(tcp, 'HOST') ?? EVERY_ADDRESS;
  return { host: host.toLowerCase() === 'localhost' ? LOOPBACK : host, port: Number.isNaN(port) ? ORACLE_CONFIG.PORT : port };
}

export function listensEverywhere(host: string): boolean {
  return host === EVERY_ADDRESS || IPAddress.tryParse(host) === null;
}

export function staticServicesOf(file: ListenerParameterFile, name: string): string[] {
  const list = file.content === null ? undefined : netParameter(file.content, `SID_LIST_${name}`);
  if (list === undefined) return [];
  const names = [...list.value.matchAll(/\(\s*(?:GLOBAL_DBNAME|SID_NAME)\s*=\s*([^)\s]+)\s*\)/gi)].map((match) => match[1]);
  return names.filter((candidate, index) => names.findIndex((earlier) => sameListener(earlier, candidate)) === index);
}

export function listenerFileParameter(file: ListenerParameterFile, parameter: string, name: string): string | undefined {
  return file.content === null ? undefined : netParameter(file.content, `${parameter}_${name}`)?.value;
}

export interface SavedListenerParameter {
  readonly parameter: string;
  readonly value: string;
}

export function withSavedParameters(content: string, listener: string, saved: readonly SavedListenerParameter[], stamp: string): string {
  const present = new Set(readNetParameters(content).map(({ name }) => name.toUpperCase()));
  const isPresent = ({ parameter }: SavedListenerParameter): boolean => present.has(`${parameter}_${listener}`.toUpperCase());
  const rewritten = content.split('\n').map((line) => {
    const written = /^\s*([\w$.-]+)\s*=/.exec(line)?.[1];
    const match = written === undefined ? undefined : saved.find(({ parameter }) => sameListener(`${parameter}_${listener}`, written));
    return match === undefined ? line : `${written} = ${match.value}`;
  }).join('\n');
  const added = saved.filter((parameter) => !isPresent(parameter));
  if (added.length === 0) return rewritten;
  return [
    rewritten.endsWith('\n') ? rewritten : `${rewritten}\n`,
    `#----ADDED BY TNSLSNR ${stamp}---`,
    ...added.map(({ parameter, value }) => `${parameter}_${listener} = ${value}`),
    '#--------------------------------------------', '',
  ].join('\n');
}
