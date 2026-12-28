import { modpGroup } from '@/crypto/dh/modp';
import { concatBytes, utf8ToBytes } from '@/crypto/encoding';
import { SHA1 } from '@/crypto/hash';
import { modPow } from '@/crypto/numbers/primes';
import { beToBig, bigToBe, byteLength } from '@/crypto/rsa';

export interface SrpGroup { readonly id: string; readonly prime: bigint; readonly generator: bigint }

const PRIME_1024 = BigInt(
  '0xeeaf0ab9adb38dd69c33f80afa8fc5e86072618775ff3c0b9ea2314c9c256576d674df7496ea81d3383b4813d692c6e0e0d5d8e250b98be48e495c1d6089dad15dc7d7b46154d6b6'
  + 'ce8ef4ad69b15d4982559b297bcf1885c529f566660e57ec68edbc3c05726cc02fd4cbf4976eaa9afd5138fe8376435b9fc61d2fc0eb06e3',
);
const PRIME_1536 = BigInt(
  '0x9def3cafb939277ab1f12a8617a47bbbdba51df499ac4c80beeea9614b19cc4d5f4f5f556e27cbde51c6a94be4607a291558903ba0d0f84380b655bb9a22e8dcdf028a7cec67f0d0'
  + '8134b1c8b97989149b609e0be3bab63d47548381dbc5b1fc764e3f4b53dd9da1158bfd3e2b9c8cf56edf019539349627db2fd53d24b7c48665772e437d6c7f8ce442734af7ccb7ae'
  + '837c264ae3a9beb87f8a2fe9b8b5292e5a021fff5e91479e8ce7a28c2442c6f315180f93499a234dcf76e3fed135f9bb',
);
const PRIME_2048 = BigInt(
  '0xac6bdb41324a9a9bf166de5e1389582faf72b6651987ee07fc3192943db56050a37329cbb4a099ed8193e0757767a13dd52312ab4b03310dcd7f48a9da04fd50e8083969edb767b0'
  + 'cf6095179a163ab3661a05fbd5faaae82918a9962f0b93b855f97993ec975eeaa80d740adbf4ff747359d041d5c33ea71d281e446b14773bca97b43a23fb801676bd207a436c6481'
  + 'f1d2b9078717461a5b9d32e688f87748544523b524b0d57d5ea77a2775d2ecfa032cfbdbf52fb3786160279004e57ae6af874e7303ce53299ccc041c7bc308d82a5698f3a8d0c382'
  + '71ae35f8e9dbfbb694b5c803d89f7ae435de236d525f54759b65e372fcd68ef20fa7111f9e4aff73',
);

const wellKnown = (id: string, group: number, generator: bigint): SrpGroup => ({ id, prime: modpGroup(group)!.prime, generator });

const GROUPS: readonly SrpGroup[] = [
  wellKnown('8192', 18, 19n), wellKnown('6144', 17, 5n), wellKnown('4096', 16, 5n), wellKnown('3072', 15, 5n),
  { id: '2048', prime: PRIME_2048, generator: 2n }, { id: '1536', prime: PRIME_1536, generator: 2n }, { id: '1024', prime: PRIME_1024, generator: 2n },
];

export const srpGroup = (id: string | null): SrpGroup | undefined => (id === null ? GROUPS[0] : GROUPS.find((group) => group.id === id));

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz./';
const BITS = 6;

export function toSrpBase64(bytes: Uint8Array): string {
  let [value, text] = [beToBig(bytes), ''];
  for (let index = 0; index < Math.ceil((bytes.length * 8) / BITS); index++) {
    text = ALPHABET[Number(value & 63n)] + text;
    value >>= 6n;
  }
  return text;
}

export function fromSrpBase64(text: string): Uint8Array | null {
  const digits = [...text.replace(/^[ \t\n]+/, '')].map((letter) => ALPHABET.indexOf(letter));
  if (digits.length === 0 || digits.length % 4 === 1 || digits.includes(-1)) return null;
  return bigToBe(digits.reduce((value, digit) => (value << 6n) | BigInt(digit), 0n), Math.floor((digits.length * BITS) / 8));
}

const minimal = (value: bigint): Uint8Array => bigToBe(value, byteLength(value));

export function srpVerifier(user: string, passPhrase: string, salt: Uint8Array, { prime, generator }: Pick<SrpGroup, 'prime' | 'generator'>): Uint8Array {
  const identity = SHA1.digest(utf8ToBytes(`${user}:${passPhrase}`));
  const secret = beToBig(SHA1.digest(concatBytes([minimal(beToBig(salt)), identity])));
  return minimal(modPow(generator, secret, prime));
}
