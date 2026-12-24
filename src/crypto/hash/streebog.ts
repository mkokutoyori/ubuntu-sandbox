import type { HashAlgorithm } from './HashAlgorithm';

const PI = [
  'fceedd11cf6e3116fbc4fada23c5044de977f0db932e99ba1736f1bb14cd5fc1f918655ae25cef21811c3c428b018e4f058402aee36a8fa0060bed987fd4d31f',
  'eb342c51eac848abf22a68a2fd3aceccb5700e56080c7612bf7213479cb75d8715a19629107b9ac7f391786f9d9eb2b13275193dff358a7e6d54c680c3bd0d57',
  'dff524a93ea843c9d779d6f67c22b903e00fecde7a94b0bcdce828504e330a4aa79760731e0062441ab83882649f2641ad454692275e552f8ca3a57d69d5953b',
  '0758b34086ac1df730376be488d9e789e11b83494c3ff8fe8d53aa90cad88561207167a42d2b095bcb9b25d0bee56c5259a674d2e6f4b4c0d166afc2394b63b6',
].join('');
const MATRIX = [
  '641c314b2b8ee083c83862965601dd1b8d70c431ac02a73607e095624504536c0edd37c48a08a6d81ca76e95091051ad3853dc371220a24770a6a56e2440598e',
  'a48b474f9ef5dc18550b8e9e21f7a530aa16012142f35760492c024284fbaec09258048415eb419d39b008152acb8227727d102a548b194ee4fa2054a80b329c',
  'f97d86d98a327728effa11af0964ee50c3e9224312c8c1a09bcf4486248d9f5d2b838811480723ba561b0d22900e4669ac361a443d1c8cd2456c34887a3805b9',
  '5b068c651810a89eb60c05ca30204d2171180a8960409a42e230140fc0802984d960281e9d1d5215afc0503c273aa42a439da0784e74555486275df09ce8aaa8',
  '0321658cba93c1380642ca05693b9f700c84890ad27623e018150f14b9ec46dd302a1e286fc58ca760543c50de970553c0a878a0a1330aa69d4df05d5f661451',
  'accc9ca9328a89504585254f64090fa08a174a9ec8121e5d092e94218d243cba125c35420748786924b86a840e90f0d2486dd4151c3dfdb990dab52a387ae76f',
  '46b60f011a83988e8c711e02341b2d0105e23c0468365a020ad97808d06cb40414aff010bdd875082843fd2067adea105086e740ce47c920a011d380818e8f40',
  '83478b07b24687641b8e0b0e798c13c83601161cf205268d6c022c38f90a4c07d8045870ef14980ead08b0e0c3282d1c47107ddd9b505a388e20faa72ba0b470',
].join('');
const ROUND_CONSTANTS = [
  'dd806559f2a6450705767436cc744d23a2422a08a460d3154b7ce09192676901714eb88d7585c4fc2f6a76432e45d016ebcb2f81c0657c1fb1085bda1ecadae9',
  'e679047021b19bb755dda21bd7cbcd565cb561c2db0aa7ca9ab5176b12d6995861d55e0f16b50131f3feea720a232b984fe39d460f70b5d76fa3b58aa99d2f1a',
  '991e96f50aba0ab2c2b6f443867adb31c1c93a376062db09d3e20fe490359eb1f2ea7514b1297b7b06f15e5f529c1f8b0a39fc286a3d8435f574dcac2bce2fc7',
  '220cbebc84e3d12e3453eaa193e837f1d8b71333935203bea9d72c82ed03d6759d721cad685e353f488e857e335c3c7df948e1a05d71e4ddef1fdfb3e81566d2',
  '601758fd7c6cfe577a56a27ea9ea63f5dfff00b723271a16bfcd1747253af5a3359e35d7800fffbd7f151c1f1686104a9a3f410c6ca923634bea6bacad474799',
  'fa68407a46647d6ebf71c57236904f350af21f66c2bec6b6cffaa6b71c9ab7b4187f9ab49af08ec62d66c4f95142a46c6fa4c33b7a3039c0ae4faeae1d3ad3d9',
  '8886564d3a14d4933517454ca23c4af306476983284a05040992abc52d822c37d3473e33197a93c9399ec6c7e6bf87c951ac86febf240954f4c70e16eeaac5ec',
  'a47f0dd4bf02e71e36acc2355951a8d969d18d2bd1a5c42ff4892bcb929b069089b4443b4ddbc49a4eb7f8719c36de1e03e7aa020c6e41419b1f5b424d93c9a7',
  '7261445183235adb0e38dc92cb1f2a607b2b8a9aa6079c54800a440bdbb2ceb13cd955b7e00d09843a7d3a1b25894224944c9ad8ec165fde378f5a541631229b',
  '74b4c7fb98459ced3698fad1153bb6c37a1e6c303b7652f49fe76702af69334b1fffe18a1b3361038941e71cff8a78db382ae548b2e4f3f3abbedea680056f52',
  '6bcaa4cd81f32d1bdea2594ac06fd85defbacd1d7d476e988a1d71efea48b9ca2001802114846679d8fa6bbbebab07613002c6cd635afe947bcd9ed0efc889fb',
  '48bc924af11bd720faf417d5d9b21b99e71da4aa88e128525d80ef9d1891cc86f82012d430219f9bcda43c32bcdf1d77d21380b00449b17a378ee767f11631ba',
].join('');

const WORDS = 8;
const BLOCK_SIZE = 64;
const ROUNDS = 12;
const FULL = 0xffffffffffffffffn;

const wordAt = (text: string, index: number): bigint => BigInt(`0x${text.slice(index * 16, index * 16 + 16)}`);

let tables: { substitution: bigint[][]; constants: BigUint64Array[] } | null = null;

function tablesOf(): NonNullable<typeof tables> {
  if (tables !== null) return tables;
  const substitution = Array.from({ length: WORDS }, (_, word) => Array.from({ length: 256 }, (_, byte) => {
    const value = Number.parseInt(PI.slice(byte * 2, byte * 2 + 2), 16);
    let out = 0n;
    for (let bit = 0; bit < 8; bit++) if ((value >> bit) & 1) out ^= wordAt(MATRIX, word * 8 + bit);
    return out;
  }));
  const constants = Array.from({ length: ROUNDS }, (_, round) => BigUint64Array.from({ length: WORDS }, (_, word) => wordAt(ROUND_CONSTANTS, round * WORDS + word)));
  tables = { substitution, constants };
  return tables;
}

function xor(a: BigUint64Array, b: BigUint64Array): BigUint64Array {
  return a.map((word, index) => word ^ b[index]);
}

function transform(a: BigUint64Array, b: BigUint64Array): BigUint64Array {
  const { substitution } = tablesOf();
  const mixed = xor(a, b);
  return BigUint64Array.from({ length: WORDS }, (_, byte) => {
    let out = 0n;
    for (let word = 0; word < WORDS; word++) out ^= substitution[word][Number((mixed[word] >> BigInt(byte * 8)) & 0xffn)];
    return out;
  });
}

function compress(h: BigUint64Array, counter: BigUint64Array, message: BigUint64Array): BigUint64Array {
  const { constants } = tablesOf();
  let key = transform(h, counter);
  let data = transform(key, message);
  for (let round = 0; round < ROUNDS - 1; round++) {
    key = transform(key, constants[round]);
    data = transform(key, data);
  }
  key = transform(key, constants[ROUNDS - 1]);
  return xor(xor(xor(key, data), h), message);
}

function add(a: BigUint64Array, b: BigUint64Array): BigUint64Array {
  let carry = 0n;
  return a.map((word, index) => {
    const sum = word + b[index] + carry;
    carry = sum >> 64n;
    return sum & FULL;
  });
}

function wordsOf(block: Uint8Array): BigUint64Array {
  const view = new DataView(block.buffer, block.byteOffset, block.length);
  return BigUint64Array.from({ length: WORDS }, (_, index) => view.getBigUint64(index * 8, true));
}

function bitCount(bits: number): BigUint64Array {
  const count = new BigUint64Array(WORDS);
  count[0] = BigInt(bits);
  return count;
}

export function streebog256(data: Uint8Array): Uint8Array {
  let h = new BigUint64Array(WORDS).fill(0x0101010101010101n);
  let counter = new BigUint64Array(WORDS);
  let sum = new BigUint64Array(WORDS);
  let at = 0;
  for (; data.length - at >= BLOCK_SIZE; at += BLOCK_SIZE) {
    const message = wordsOf(data.subarray(at, at + BLOCK_SIZE));
    h = compress(h, counter, message);
    counter = add(counter, bitCount(BLOCK_SIZE * 8));
    sum = add(sum, message);
  }
  const last = new Uint8Array(BLOCK_SIZE);
  last.set(data.subarray(at));
  last[data.length - at] = 1;
  const message = wordsOf(last);
  h = compress(h, counter, message);
  counter = add(counter, bitCount((data.length - at) * 8));
  sum = add(sum, message);
  const zero = new BigUint64Array(WORDS);
  h = compress(compress(h, zero, counter), zero, sum);
  const out = new Uint8Array(32);
  const view = new DataView(out.buffer);
  for (let index = 0; index < 4; index++) view.setBigUint64(index * 8, h[index + 4], true);
  return out;
}

export const STREEBOG256: HashAlgorithm = { digestSize: 32, blockSize: BLOCK_SIZE, digest: streebog256 };
