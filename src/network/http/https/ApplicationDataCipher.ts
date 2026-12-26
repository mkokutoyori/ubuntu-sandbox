/**
 * RFC 8446 §5.2/§5.3 — protection des données applicatives, en
 * AES-128-GCM RÉEL depuis l'étage 2.
 *
 * Ce que c'était : le XOR de flux de `SimulatedTls.ts`. Réversible sans
 * clé pour qui connaît deux textes clairs, et surtout SANS
 * AUTHENTIFICATION — un enregistrement modifié en vol se déchiffrait en
 * silence, ce qu'aucun AEAD ne permet. `openRecord` peut désormais
 * échouer, et c'est l'apport principal : une altération est DÉTECTÉE.
 *
 * Le cadrage, les numéros de séquence par enregistrement et la remorque
 * de type du §5.2 n'ont pas bougé ; seule la primitive change. Les clés
 * viennent du secret de trafic par `HKDF-Expand-Label` (§7.3), ce qui
 * n'était possible qu'une fois l'étage 1 en place.
 */
import {
  deriveRecordKeys, sealRecord, openRecord, type RecordKeys,
} from '@/network/tls/recordProtection';
import { fragmentAsRecords, fragmentPlaintext, paddedToBlock, reassembleRecords, reassembleFragments, type TlsRecord } from '@/network/tls/recordLayer';
import type { TrafficProtection } from '@/network/tls/trafficProtection';
import { suiteInfo, type Tls13Traffic } from '@/network/tls/suite13';
import { nextTrafficSecret } from '@/network/tls/keySchedule';
import { decodeHandshakeMessage } from '@/network/tls/messages';
import { ALERT_DESCRIPTION_CODE, type AlertDescription } from '@/network/tls/alerts';
import type { ContentType } from '@/network/tls/types';
import { concatBytes } from '@/crypto/encoding';

function isLegacy(traffic: TrafficProtection): traffic is Exclude<TrafficProtection, string | Tls13Traffic> {
  return typeof traffic !== 'string' && 'kind' in traffic && traffic.kind === 'legacy';
}

export interface EncryptedApplicationData {
  readonly records: TlsRecord[];
  /** Sequence number the peer must start decrypting from for its next receive. */
  readonly nextSeq: number;
}

/**
 * Les clés d'enregistrement sont dérivées à chaque appel plutôt que
 * gardées : les appelants passent un secret, et le mémoriser ici ferait
 * servir l'ancien après un `KeyUpdate`. Le coût est une expansion HKDF
 * par lot, pas par octet.
 */
function keys(traffic: string | Tls13Traffic): RecordKeys {
  return typeof traffic === 'string' ? deriveRecordKeys(traffic) : deriveRecordKeys(traffic.secret, traffic.suite);
}

/**
 * Wraps `plaintext` per §5.2 (content-type trailer via `fragmentAsRecords`'s
 * protected mode) then encrypts each resulting fragment independently,
 * consuming one sequence number per record.
 */
export function encryptApplicationData(
  traffic: TrafficProtection, startSeq: number, plaintext: Uint8Array, contentType: ContentType = 'application_data',
): EncryptedApplicationData {
  if (isLegacy(traffic)) {
    let legacySeq = startSeq;
    const sealed = fragmentPlaintext(contentType, plaintext, traffic.maxFragment).map((record): TlsRecord => traffic.seal(legacySeq++, record));
    return { records: sealed, nextSeq: legacySeq };
  }
  const k = keys(traffic);
  const limit = typeof traffic === 'string' ? undefined : traffic.maxFragment;
  const base = typeof traffic === 'string' ? 0 : traffic.sequenceBase ?? 0;
  const padding = typeof traffic === 'string' ? 0 : traffic.paddingBlock ?? 0;
  const records = fragmentAsRecords(contentType, plaintext, true, limit).map((record) => paddedToBlock(record, padding));
  let seq = startSeq;
  const encrypted = records.map((record): TlsRecord => sealRecord(k, base + seq++, record));
  return { records: encrypted, nextSeq: seq };
}

export interface DecryptedApplicationData {
  readonly plaintext: Uint8Array;
  readonly nextSeq: number;
  readonly closed?: boolean;
  readonly fatalAlert?: AlertDescription;
  readonly peerKeyUpdates?: number;
  readonly peerRequestedKeyUpdate?: boolean;
  readonly renegotiation?: { readonly records: readonly TlsRecord[]; readonly sequence: number };
}

/**
 * L'échec d'authentification d'un enregistrement — mauvaise clé, mauvais
 * numéro de séquence, ou octets modifiés en vol.
 *
 * C'est une exception et non un retour vide parce que le §5.2 en fait une
 * alerte FATALE (`bad_record_mac`) : un appelant qui recevrait un texte
 * clair vide pourrait le confondre avec « rien à lire », c'est-à-dire
 * exactement ce qu'un attaquant voudrait. Le comportement observable ne
 * change d'ailleurs pas pour les appelants existants : avant l'étage 2,
 * du XOR mal déchiffré faisait déjà lever `reassembleRecords`, faute de
 * remorque de type valide.
 */
export class RecordOverflowError extends Error {
  constructor() { super('record_overflow'); this.name = 'RecordOverflowError'; }
}

export class BadRecordMacError extends Error {
  constructor() { super('bad_record_mac'); this.name = 'BadRecordMacError'; }
}

const FATAL_LEVEL = 2;

const announcesClosure = (contentType: ContentType, [, description]: Uint8Array): boolean =>
  contentType === 'alert' && description === ALERT_DESCRIPTION_CODE.close_notify;

function fatalAlertIn(contentType: ContentType, [level, description]: Uint8Array): AlertDescription | null {
  if (contentType !== 'alert' || level !== FATAL_LEVEL) return null;
  return (Object.keys(ALERT_DESCRIPTION_CODE) as AlertDescription[]).find((name) => ALERT_DESCRIPTION_CODE[name] === description) ?? null;
}

/** L'inverse d'`encryptApplicationData`. */
export function decryptApplicationData(
  traffic: TrafficProtection, startSeq: number, records: readonly TlsRecord[],
): DecryptedApplicationData {
  if (isLegacy(traffic)) {
    let legacySeq = startSeq;
    const opened: TlsRecord[] = [];
    for (const [index, record] of records.entries()) {
      const plain = traffic.open(legacySeq, record);
      if (plain === null) throw new BadRecordMacError();
      if (plain.fragment.length > traffic.maxFragment) throw new RecordOverflowError();
      if (plain.contentType === 'handshake') {
        return { plaintext: joinedPlaintext(opened), nextSeq: legacySeq, renegotiation: { records: records.slice(index), sequence: legacySeq } };
      }
      legacySeq++;
      if (plain.contentType === 'application_data') opened.push(plain);
      const fatal = fatalAlertIn(plain.contentType, plain.fragment);
      if (fatal !== null) return { plaintext: joinedPlaintext(opened), nextSeq: legacySeq, fatalAlert: fatal };
      if (announcesClosure(plain.contentType, plain.fragment)) return { plaintext: joinedPlaintext(opened), nextSeq: legacySeq, closed: true };
    }
    return { plaintext: joinedPlaintext(opened), nextSeq: legacySeq };
  }
  let current: string | Tls13Traffic = traffic;
  let k = keys(current);
  let base = typeof current === 'string' ? 0 : current.sequenceBase ?? 0;
  let seq = startSeq;
  let peerKeyUpdates = 0;
  let peerRequestedKeyUpdate = false;
  const parts: Uint8Array[] = [];
  for (const record of records) {
    const clair = openRecord(k, base + seq++, record);
    if (clair === null) throw new BadRecordMacError();
    if (typeof current !== 'string' && current.maxFragment !== undefined && clair.fragment.length > current.maxFragment + 1) {
      throw new RecordOverflowError();
    }
    const inner = reassembleRecords([clair], true);
    if (inner.contentType === 'application_data') parts.push(inner.plaintext);
    const fatal = fatalAlertIn(inner.contentType, inner.plaintext);
    if (fatal !== null) return { plaintext: concatBytes(parts), nextSeq: seq, fatalAlert: fatal };
    if (announcesClosure(inner.contentType, inner.plaintext)) return { plaintext: concatBytes(parts), nextSeq: seq, closed: true };
    if (inner.contentType === 'handshake' && typeof current !== 'string') {
      const message = decodeHandshakeMessage(inner.plaintext);
      if (message.kind === 'key_update') {
        current = { ...current, secret: nextTrafficSecret(current.secret, suiteInfo(current.suite).hash), sequenceBase: 0 };
        k = keys(current);
        base = 0;
        seq = 0;
        peerKeyUpdates++;
        peerRequestedKeyUpdate = message.requestUpdate;
      }
    }
  }
  const plaintext = concatBytes(parts);
  return peerKeyUpdates === 0 ? { plaintext, nextSeq: seq } : { plaintext, nextSeq: seq, peerKeyUpdates, peerRequestedKeyUpdate };
}

function joinedPlaintext(records: readonly TlsRecord[]): Uint8Array {
  return records.length === 0 ? new Uint8Array(0) : reassembleFragments(records).plaintext;
}
