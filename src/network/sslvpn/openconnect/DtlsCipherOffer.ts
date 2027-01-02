import { parseGnutlsPriority } from '@/network/tls/gnutls/GnutlsPriority';

interface DtlsCipher { readonly name: string; readonly cipher: string; readonly mac: string; readonly cisco12: boolean }

const PRIORITY = 'NORMAL:-VERS-SSL3.0:+SHA256:%COMPAT';
const entry = (name: string, cipher: string, mac: string, cisco12 = false): DtlsCipher => ({ name, cipher, mac, cisco12 });

const CIPHERS: readonly DtlsCipher[] = [
  entry('DHE-RSA-AES128-SHA', 'AES-128-CBC', 'SHA1'), entry('DHE-RSA-AES256-SHA', 'AES-256-CBC', 'SHA1'), entry('AES128-SHA', 'AES-128-CBC', 'SHA1'), entry('AES256-SHA', 'AES-256-CBC', 'SHA1'),
  entry('DES-CBC3-SHA', '3DES-CBC', 'SHA1'), entry('OC-DTLS1_2-AES128-GCM', 'AES-128-GCM', 'AEAD'), entry('OC-DTLS1_2-AES256-GCM', 'AES-256-GCM', 'AEAD'),
  entry('OC2-DTLS1_2-CHACHA20-POLY1305', 'CHACHA20-POLY1305', 'AEAD'), entry('DHE-RSA-AES128-SHA', 'AES-128-CBC', 'SHA1', true), entry('DHE-RSA-AES256-SHA', 'AES-256-CBC', 'SHA1', true),
  entry('AES128-SHA', 'AES-128-CBC', 'SHA1', true), entry('AES256-SHA', 'AES-256-CBC', 'SHA1', true), entry('ECDHE-RSA-AES256-GCM-SHA384', 'AES-256-GCM', 'AEAD', true),
  entry('ECDHE-RSA-AES128-GCM-SHA256', 'AES-128-GCM', 'AEAD', true), entry('AES128-GCM-SHA256', 'AES-128-GCM', 'AEAD', true), entry('AES256-GCM-SHA384', 'AES-256-GCM', 'AEAD', true),
];

export interface DtlsCipherOffer { readonly legacy: string; readonly cisco12: string }

export function dtlsCipherOffer(): DtlsCipherOffer {
  const parsed = parseGnutlsPriority(PRIORITY);
  const used = new Set<DtlsCipher>();
  for (const suite of parsed.ok ? parsed.priority.offeredSuites : []) {
    const next = CIPHERS.find((each) => !used.has(each) && each.cipher === suite.cipher && each.mac === suite.mac);
    if (next !== undefined) used.add(next);
  }
  const named = (cisco12: boolean): readonly string[] => [...used].filter((each) => each.cisco12 === cisco12).map(({ name }) => name);
  return { legacy: ['PSK-NEGOTIATE', ...named(false)].join(':'), cisco12: named(true).join(':') };
}
