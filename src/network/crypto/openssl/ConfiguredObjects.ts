import type { Errno } from '@/network/core/Errno';
import { addOwnObject, objectByIdentifier, objectByText } from '@/network/pki/der/objectIdentifiers';
import { asn1LibraryError } from './Asn1Dump';
import { configString, type ConfigFile } from './OpenSslConfig';
import type { QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';

const OBJECT_EXISTS: QueuedError = {
  code: 0x04000066, library: 'object identifier routines', routine: 'OBJ_create', reason: 'oid exists', file: '../crypto/objects/obj_dat.c', line: 700,
};

const identifierError = (code: number, reason: string, line: number): QueuedError => asn1LibraryError(code, 'a2d_ASN1_OBJECT', reason, 'a_object.c', line);

function identifierProblem(text: string): QueuedError | null {
  if (!/^[0-2]/.test(text)) return identifierError(122, 'first num too large', 72);
  if (text.length === 1) return identifierError(138, 'missing second number', 77);
  if (!/^.[. ]/.test(text)) return identifierError(131, 'invalid separator', 85);
  if (/[^0-9. ]/.test(text)) return identifierError(130, 'invalid digit', 99);
  return /^[01][. ](?:[4-9]\d|\d{3,})/.test(text) ? identifierError(147, 'second number too large', 118) : null;
}

export function createObject(oid: string, shortName: string, longName: string): QueuedError | null {
  if (objectByText(shortName) !== undefined || objectByText(longName) !== undefined) return OBJECT_EXISTS;
  const problem = identifierProblem(oid);
  if (problem !== null) return problem;
  if (objectByIdentifier(oid) !== undefined) return { ...OBJECT_EXISTS, line: 711 };
  addOwnObject({ oid, shortName, longName });
  return null;
}

export function createObjectsOfFile(text: string): void {
  for (const line of text.split('\n')) {
    const match = /^([0-9.]+)(?:\s+(\S+)(?:\s+(.*?))?)?\s*$/.exec(line);
    if (match === null || match[2] === undefined || createObject(match[1], match[2], match[3] || match[2]) !== null) return;
  }
}

export interface ObjectProblem { readonly message: string; readonly errors: readonly QueuedError[] }

export function createConfiguredObjects(host: OpenSslHost, config: ConfigFile, onUnreadableFile: (path: string, errno: Errno) => void = () => undefined): ObjectProblem | null {
  const file = configString(config, 'default', 'oid_file');
  const errno = file === undefined ? null : host.readErrno(file);
  if (errno !== null) onUnreadableFile(file!, errno);
  else if (file !== undefined) createObjectsOfFile(host.readFile(file) ?? '');
  const section = configString(config, 'default', 'oid_section');
  if (section === undefined) return null;
  const entries = config.sections.get(section);
  if (entries === undefined) return { message: `problem loading oid section ${section}`, errors: [] };
  for (const [name, value] of entries) {
    const problem = createObject(value, name, name);
    if (problem !== null) return { message: `problem creating object ${name}=${value}`, errors: [problem] };
  }
  return null;
}
