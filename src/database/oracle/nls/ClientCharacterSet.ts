import type { DescribedObject } from '../commands/DescribeObject';
import { SINGLE_BYTE_TABLES, type SingleByteTable } from './characterSetTables';
import { CLIENT_CHARACTER_SET_WITHOUT_NLS_LANG, type ClientNlsOutcome } from './ClientNls';

const NON_ASCII = /[^\x00-\x7f]/;
const REPLACEMENT_CHARACTER = '\uFFFD';
const FIRST_UPPER_BYTE = 0x80;
const terminalEncoder = new TextEncoder();
const terminalDecoder = new TextDecoder('utf-8');

const MULTIBYTE_CLIENTS: Readonly<Record<string, number>> = { AL32UTF8: 4, UTF8: 3, ZHS16GBK: 2, JA16SJIS: 2 };

export interface ClientCharacterSet {
  readonly bytesPerCharacter: number;
  typed(text: string): string;
  shown(text: string): string;
  toServer(text: string): string;
  fromServer(text: string): string;
}

const unchanged = (text: string): string => text;

const unconvertedClient = (bytesPerCharacter: number): ClientCharacterSet => ({ bytesPerCharacter, typed: unchanged, shown: unchanged, toServer: unchanged, fromServer: unchanged });

class SingleByteClient implements ClientCharacterSet {
  readonly bytesPerCharacter = 1;
  private readonly encoded: ReadonlyMap<string, string>;

  constructor(private readonly table: SingleByteTable) {
    const encoded = new Map<string, string>();
    for (const [byte, characters] of Object.entries(table.closest)) for (const character of characters) encoded.set(character, byte);
    [...table.upperHalf].forEach((character, index) => {
      if (character !== REPLACEMENT_CHARACTER) encoded.set(character, String.fromCharCode(FIRST_UPPER_BYTE + index));
    });
    this.encoded = encoded;
  }

  typed(text: string): string {
    return NON_ASCII.test(text) ? Array.from(terminalEncoder.encode(text), (byte) => String.fromCharCode(byte)).join('') : text;
  }

  shown(text: string): string {
    return NON_ASCII.test(text) ? terminalDecoder.decode(Uint8Array.from(text, (unit) => unit.charCodeAt(0))) : text;
  }

  toServer(text: string): string {
    return NON_ASCII.test(text) ? Array.from(text, (unit) => (NON_ASCII.test(unit) ? this.table.upperHalf[unit.charCodeAt(0) - FIRST_UPPER_BYTE] : unit)).join('') : text;
  }

  fromServer(text: string): string {
    return NON_ASCII.test(text) ? Array.from(text, (character) => (NON_ASCII.test(character) ? this.encoded.get(character) ?? this.table.replacement : character)).join('') : text;
  }
}

const singleByteClients = new Map<string, ClientCharacterSet>();

export function clientCharacterSetOf(name: string): ClientCharacterSet {
  const table = SINGLE_BYTE_TABLES[name.toUpperCase()];
  if (table === undefined) return unconvertedClient(MULTIBYTE_CLIENTS[name.toUpperCase()] ?? 1);
  const known = singleByteClients.get(name) ?? new SingleByteClient(table);
  singleByteClients.set(name, known);
  return known;
}

export function clientCharacterSetIn(environment: ClientNlsOutcome): ClientCharacterSet {
  return clientCharacterSetOf(environment.kind === 'set' ? environment.nls.characterSet : CLIENT_CHARACTER_SET_WITHOUT_NLS_LANG);
}

export function receivedDescription(described: DescribedObject, received: (text: string) => string): DescribedObject {
  switch (described.kind) {
    case 'columns': return { ...described, columns: described.columns.map((column) => ({ ...column, name: received(column.name) })) };
    case 'missing': return { ...described, error: received(described.error) };
    default: return described;
  }
}
