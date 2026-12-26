import type { VirtualFileSystem } from '../VirtualFileSystem';
import { UfwError } from './UfwErrors';
import { UFW_PROFILES_DIRECTORY } from './ApplicationProfileFiles';
import { UfwRule } from './UfwRule';
import { parsePortAndProtocol, protocolOfService, pythonInteger, type ServicePortLookup } from './UfwServices';

export type UfwProfile = ReadonlyMap<string, string>;

const MAX_SIZE = 10 * 1024 * 1024;
const MAX_NAME = 64;
const MAX_VALUE = 1024;
const SET_ASIDE = ['.dpkg-new', '.dpkg-old', '.dpkg-dist', '.rpmnew', '.rpmsave', '~'];
const REQUIRED_FIELDS = ['title', 'description', 'ports'];
const DEFAULT_SECTION = 'DEFAULT';

class NotAnIniFile extends Error {}

function readIni(text: string): Map<string, Map<string, string>> {
  const sections = new Map<string, Map<string, string[]>>();
  const defaults = new Map<string, string[]>();
  let options: Map<string, string[]> | null = null;
  let current: string[] | null = null;
  let indent = 0;
  for (const line of text.replace(/\n$/, '').split('\n')) {
    const value = line.trim();
    if (value.startsWith('#') || value.startsWith(';')) continue;
    if (value === '') {
      if (current !== null) current.push('');
      continue;
    }
    const lineIndent = line.length - line.trimStart().length;
    if (current !== null && lineIndent > indent) {
      current.push(value);
      continue;
    }
    indent = lineIndent;
    const header = /^\[(.+)\]/.exec(value);
    if (header !== null) {
      if (header[1] === DEFAULT_SECTION) options = defaults;
      else {
        if (sections.has(header[1])) throw new NotAnIniFile();
        options = new Map();
        sections.set(header[1], options);
      }
      current = null;
      continue;
    }
    const option = /^(.*?)\s*[=:]\s*(.*)$/.exec(value);
    if (options === null || option === null || option[1] === '') throw new NotAnIniFile();
    const name = option[1].toLowerCase();
    if (options.has(name)) throw new NotAnIniFile();
    current = [option[2].trim()];
    options.set(name, current);
  }
  const joined = (values: ReadonlyMap<string, readonly string[]>): Array<[string, string]> =>
    [...values].map(([name, lines]) => [name, lines.join('\n').trimEnd()]);
  return new Map([...sections].map(([name, values]) => [name, new Map([...joined(defaults), ...joined(values)])]));
}

export function isValidProfileName(name: string): boolean {
  return name !== 'all' && pythonInteger(name) === null && /^[a-zA-Z0-9][a-zA-Z0-9 _\-.+]*$/.test(name);
}

export const portsOfProfile = (profile: UfwProfile): string[] => {
  const ports = profile.get('ports');
  return ports === undefined || ports === '' ? [] : ports.split('|');
};

export function verifyProfile(name: string, profile: UfwProfile, services: ServicePortLookup): void {
  for (const field of REQUIRED_FIELDS) {
    const value = profile.get(field);
    if (value === undefined) throw new UfwError(`Profile '${name}' missing required field '${field}'`);
    if (value === '') throw new UfwError(`Profile '${name}' has empty required field '${field}'`);
  }
  try {
    for (const entry of portsOfProfile(profile)) {
      const [port, protocol] = parsePortAndProtocol(entry);
      if (protocol === 'any' && /[:,]/.test(port)) throw new UfwError('');
      new UfwRule('ACCEPT', protocol, services, { port });
    }
  } catch {
    throw new UfwError(`Invalid ports in profile '${name}'`);
  }
}

function problemOf(name: string, profile: UfwProfile, services: ServicePortLookup): string | null {
  if (name.length > MAX_NAME) return 'name too long';
  if (!isValidProfileName(name)) return 'invalid name';
  if (protocolOfService(name, services) !== null) return 'also in /etc/services';
  for (const [field, value] of profile) {
    if (field.length > MAX_NAME) return 'field too long';
    if (value.length > MAX_VALUE) return `value too long for '${field}'`;
  }
  return null;
}

export function readProfiles(vfs: VirtualFileSystem, services: ServicePortLookup, warn: (message: string) => void): Map<string, UfwProfile> {
  const names = vfs.listDirectory(UFW_PROFILES_DIRECTORY);
  if (names === null) throw new UfwError('Profiles directory does not exist');
  const profiles = new Map<string, UfwProfile>();
  let readSoFar = 0;
  for (const file of names.map(({ name }) => name).filter((name) => name !== '.' && name !== '..').sort()) {
    const path = `${UFW_PROFILES_DIRECTORY}/${file}`;
    const inode = vfs.resolveInode(path);
    if (inode?.type !== 'file' || file.startsWith('.') || SET_ASIDE.some((suffix) => file.endsWith(suffix))) continue;
    const { size } = inode;
    if (size > MAX_SIZE) { warn(`Skipping '${file}': too big`); continue; }
    if (readSoFar + size > MAX_SIZE) { warn(`Skipping '${file}': too many files read already`); continue; }
    readSoFar += size;
    let sections: Map<string, Map<string, string>>;
    try {
      sections = readIni(vfs.readFile(path) ?? '');
    } catch (error) {
      if (!(error instanceof NotAnIniFile)) throw error;
      warn(`Skipping '${file}': couldn't process`);
      continue;
    }
    for (const [name, profile] of sections) {
      const problem = problemOf(name, profile, services);
      if (problem !== null) { warn(`Skipping '${name}': ${problem}`); continue; }
      if (profiles.has(name)) warn(`Duplicate profile '${name}', using last found`);
      try {
        verifyProfile(name, profile, services);
        profiles.set(name, profile);
      } catch (error) {
        if (!(error instanceof UfwError)) throw error;
        warn(`"${error.message}"`);
      }
    }
  }
  return profiles;
}
