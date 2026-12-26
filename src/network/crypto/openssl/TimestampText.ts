import { bytesToHex } from '@/crypto/encoding';
import { children, integerMagnitude, oidValue, parseDer } from '@/network/pki/der/Asn1';
import { objectByIdentifier, objectLongName } from '@/network/pki/der/objectIdentifiers';
import type { ExtensionNode } from '@/network/pki/der/X509Der';
import { extensionValueText, listedNameText } from './ExtensionText';
import { opensslDate, opensslHexDump } from './OpenSslText';
import { hasBit, type Accuracy, type Imprint, type TimestampInfo, type TimestampRequest, type TimestampStatus } from './TimestampStructures';

const STATUS_TEXTS: readonly string[] = ['Granted.', 'Granted with modifications.', 'Rejected.', 'Waiting.', 'Revocation warning.', 'Revoked.'];

export const FAILURE = {
  badAlgorithm: 0, badRequest: 2, badDataFormat: 5, timeNotAvailable: 14, unacceptedPolicy: 15, unacceptedExtension: 16, additionalInformationNotAvailable: 17, systemFailure: 25,
} as const;

const FAILURES: readonly { readonly bit: number; readonly name: string; readonly text: string }[] = [
  { bit: FAILURE.badAlgorithm, name: 'badAlg', text: 'unrecognized or unsupported algorithm identifier' },
  { bit: FAILURE.badRequest, name: 'badRequest', text: 'transaction not permitted or supported' },
  { bit: FAILURE.badDataFormat, name: 'badDataFormat', text: 'the data submitted has the wrong format' },
  { bit: FAILURE.timeNotAvailable, name: 'timeNotAvailable', text: "the TSA's time source is not available" },
  { bit: FAILURE.unacceptedPolicy, name: 'unacceptedPolicy', text: 'the requested TSA policy is not supported by the TSA' },
  { bit: FAILURE.unacceptedExtension, name: 'unacceptedExtension', text: 'the requested extension is not supported by the TSA' },
  { bit: FAILURE.additionalInformationNotAvailable, name: 'addInfoNotAvailable', text: 'the additional information requested could not be understood or is not available' },
  { bit: FAILURE.systemFailure, name: 'systemFailure', text: 'the request cannot be handled due to system failure' },
];

const presentFailures = ({ failures }: TimestampStatus): typeof FAILURES => (failures === null ? [] : FAILURES.filter(({ bit }) => hasBit(failures, bit)));

export const failureNames = (status: TimestampStatus): string => presentFailures(status).map(({ name }) => name).join(',') || 'unspecified';

function integerText(encoded: Uint8Array | number): string {
  const hex = typeof encoded === 'number' ? encoded.toString(16) : bytesToHex(integerMagnitude(parseDer(encoded)));
  return `0x${(hex.length % 2 === 1 ? `0${hex}` : hex).toUpperCase()}`;
}

const presentOr = <T>(value: T | null, text: (value: T) => string): string => (value === null ? 'unspecified' : text(value));

function imprintLines({ algorithm, digest }: Imprint): string[] {
  const oid = oidValue(children(parseDer(algorithm))[0]);
  return [`Hash Algorithm: ${objectByIdentifier(oid)?.longName ?? 'UNKNOWN'}`, 'Message data:', ...opensslHexDump(digest, '    ')];
}

function extensionLines(extensions: readonly ExtensionNode[]): string[] {
  return ['Extensions:', ...extensions.flatMap((extension) => [
    `${objectLongName(extension.oid)}:${extension.critical ? ' critical' : ''}`, extensionValueText(extension, '    '),
  ])];
}

const joined = (lines: readonly string[]): string => lines.map((line) => `${line}\n`).join('');

export function requestText(request: TimestampRequest): string {
  return joined([
    `Version: ${request.version}`, ...imprintLines(request.imprint), `Policy OID: ${presentOr(request.policy, objectLongName)}`,
    `Nonce: ${presentOr(request.nonce, integerText)}`, `Certificate required: ${request.wantsCertificate ? 'yes' : 'no'}`, ...extensionLines(request.extensions),
  ]);
}

function timeText(time: string): string {
  const [, year, month, day, hour, minute, second, fraction = ''] = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?(\.\d+)?Z?$/.exec(time) ?? [];
  if (year === undefined) return 'Bad time value';
  const text = opensslDate(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second ?? 0)));
  return text.replace(/(\d\d:\d\d:\d\d)/, `$1${fraction}`);
}

const accuracyText = ({ seconds, millis, micros }: Accuracy): string =>
  `${presentOr(seconds, integerText)} seconds, ${presentOr(millis, integerText)} millis, ${presentOr(micros, integerText)} micros`;

export function infoText(info: TimestampInfo): string {
  return joined([
    `Version: ${info.version}`, `Policy OID: ${objectLongName(info.policy)}`, ...imprintLines(info.imprint), `Serial number: ${integerText(info.serial)}`,
    `Time stamp: ${timeText(info.time)}`, `Accuracy: ${presentOr(info.accuracy, accuracyText)}`, `Ordering: ${info.ordering ? 'yes' : 'no'}`,
    `Nonce: ${presentOr(info.nonce, integerText)}`, `TSA: ${presentOr(info.authority, listedNameText)}`, ...extensionLines(info.extensions),
  ]);
}

export function responseText(status: TimestampStatus, info: TimestampInfo | null): string {
  const failures = presentFailures(status).map(({ text }) => text).join(', ');
  return joined([
    'Status info:', `Status: ${STATUS_TEXTS[status.status] ?? 'out of bounds'}`, `Status description: ${status.texts.join('\n\t') || 'unspecified'}`,
    `Failure info: ${failures || 'unspecified'}`, '', 'TST info:',
  ]) + (info === null ? 'Not included.\n' : infoText(info));
}
