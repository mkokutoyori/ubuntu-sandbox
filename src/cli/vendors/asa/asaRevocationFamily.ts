import type { CommandSpec } from '../../CommandTable';
import { asaSpec, choice, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaRevocationHost {
  acceptSubordinates(on: boolean): string;
  ocspUrl(url: string | undefined): string;
  ocspNonce(disabled: boolean): string;
  matchCertificate(text: string, present: boolean): string;
  configureCrl(present: boolean): string;
  crlPolicy(policy: string): string;
  crlCacheTime(minutes: string | undefined): string;
  crlSetting(change: { enforcesNextUpdate?: boolean; http?: boolean }): string;
  certificateMap(text: string, present: boolean): string;
  criterion(field: 'subject-name' | 'issuer-name', text: string, present: boolean): string;
}

export interface AsaTrustpoolHost {
  importPool(text: string): string;
  exportPool(target: string): string;
  removeFromPool(text: string): string;
  clearPool(): string;
  showPool(): string;
}

const TRUSTPOINT = ['config-ca-trustpoint'];
const CRL = ['config-ca-crl'];
const MAP = ['config-ca-cert-map'];

const NAMED = [['subject-name', 'Subject name of the certificate'], ['issuer-name', 'Issuer name of the certificate']] as const;

export function asaRevocationFamily(host: () => AsaRevocationHost): CommandSpec[] {
  const whole = (id: string, path: readonly string[], text: string, description: string, modes: readonly string[], run: (text: string, present: boolean) => string): CommandSpec => (
    { ...asaSpec(id, [...path, rest('text', text)], description, modes, ({ text: typed }) => run(typed ?? '', true), ({ text: typed }) => run(typed ?? '', false)), undoOmitsArguments: false } as CommandSpec);
  return [
    asaSpec('trustpoint-accept-subordinates', ['accept-subordinates'], 'Accept subordinate CA certificates sent by the peer', TRUSTPOINT, () => host().acceptSubordinates(true), () => host().acceptSubordinates(false)),
    asaSpec('trustpoint-ocsp-url', ['ocsp', 'url', word('url', 'OCSP server URL')], 'OCSP server URL', TRUSTPOINT, ({ url }) => host().ocspUrl(url), () => host().ocspUrl(undefined)),
    asaSpec('trustpoint-ocsp-nonce', ['ocsp', 'disable-nonce'], 'Disable OCSP Nonce Extension', TRUSTPOINT, () => host().ocspNonce(true), () => host().ocspNonce(false)),
    whole('trustpoint-match-certificate', ['match', 'certificate'], 'Certificate map, override ocsp or cdp, sequence and url', 'Match a certificate map', TRUSTPOINT, (text, present) => host().matchCertificate(text, present)),
    asaSpec('trustpoint-crl-configure', ['crl', 'configure'], 'Configure the retrieval of the revocation lists', TRUSTPOINT, () => host().configureCrl(true), () => host().configureCrl(false)),
    asaSpec('crl-policy', ['policy', choice([['both', 'Distribution points of the certificate, then static ones'], ['cdp', 'Distribution points of the certificate'], ['static', 'Static distribution points']], 'policy')],
      'Source of the revocation list', CRL, ({ policy }) => host().crlPolicy(policy ?? 'cdp')),
    asaSpec('crl-cache-time', ['cache-time', word('minutes', '<1-1440>  Minutes a revocation list stays in the cache')], 'Time a revocation list stays in the cache', CRL, ({ minutes }) => host().crlCacheTime(minutes), () => host().crlCacheTime(undefined)),
    asaSpec('crl-enforcenextupdate', ['enforcenextupdate'], 'Require a NextUpdate that has not lapsed', CRL, () => host().crlSetting({ enforcesNextUpdate: true }), () => host().crlSetting({ enforcesNextUpdate: false })),
    asaSpec('crl-protocol-http', ['protocol', 'http'], 'Permit HTTP to retrieve a revocation list', CRL, () => host().crlSetting({ http: true }), () => host().crlSetting({ http: false })),
    whole('crypto-ca-certificate-map', ['crypto', 'ca', 'certificate', 'map'], 'Map name and sequence, or sequence alone', 'Define a certificate mapping rule', ['config'], (text, present) => host().certificateMap(text, present)),
    ...NAMED.map(([field, description]) => whole(`certificate-map-${field}`, [field], 'attr tag, then co, eq, nc or ne, then the value', description, MAP, (text, present) => host().criterion(field, text, present))),
  ];
}

export function asaTrustpoolFamily(host: () => AsaTrustpoolHost): CommandSpec[] {
  const NOCONFIRM = { ...choice([['noconfirm', 'Suppress all prompts']], 'noconfirm'), optional: true };
  return [
    asaSpec('trustpool-import', ['crypto', 'ca', 'trustpool', 'import', rest('text', 'clean, url, noconfirm, signature-required')], 'Import the certificates of the trustpool', ['config'], ({ text }) => host().importPool(text ?? '')),
    asaSpec('trustpool-export', ['crypto', 'ca', 'trustpool', 'export', word('file', 'File that receives the certificates')], 'Export the certificates of the trustpool', ASA_ENABLED_MODES, ({ file }) => host().exportPool(file ?? '')),
    asaSpec('trustpool-remove', ['crypto', 'ca', 'trustpool', 'remove', rest('text', 'Certificate fingerprint')], 'Remove a certificate from the trustpool', ASA_ENABLED_MODES, ({ text }) => host().removeFromPool(text ?? '')),
    asaSpec('trustpool-clear', ['clear', 'crypto', 'ca', 'trustpool', NOCONFIRM], 'Remove all the certificates of the trustpool', ASA_ENABLED_MODES, () => host().clearPool()),
    asaSpec('trustpool-show', ['show', 'crypto', 'ca', 'trustpool'], 'Display the certificates of the trustpool', ASA_ENABLED_MODES, () => host().showPool()),
  ];
}
