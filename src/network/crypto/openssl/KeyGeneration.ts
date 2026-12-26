import { groupNamed, modpGroup, MODP_GROUPS, namedGroupOf, RFC5114_GROUPS, type ModpGroup } from '@/crypto/dh/modp';
import type { DhParameters } from '@/crypto/dh/keys';
import { generateDsaDomain, type DsaDomain, type DsaGenerationMethod, type DsaGenerationProof } from '@/crypto/dsa';
import { DEFAULT_PSS_RESTRICTIONS, type PssRestrictions } from '@/network/pki/signatureAlgorithms';
import { largestPrimeCount, PUBLIC_EXPONENT, type RsaKeyShape } from '@/crypto/rsa';
import { generatePrime, type PrimeGenerationEvent } from '@/crypto/numbers/primes';
import { PkiKeyPair } from '@/network/pki/PkiKeyPair';
import { NAMED_CURVE_ENCODING } from '@/network/pki/der/EcEncoding';
import { generatedKeyEncoding, isParameterEncoding } from './EcEncodingOptions';
import type { KeyParameters } from './KeyParameters';
import { LIBRARY, namedError } from './namedErrors';
import { openSslCurve } from './OpenSslCurves';
import { findDigest } from './OpenSslDigests';
import { controlNotSupported, fetchUnsupported, KEY_SIZE_TOO_SMALL, type QueuedError } from './OpenSslErrorQueue';
import { LARGEST_COMPUTED_SAFE_PRIME } from './OpenSslPrime';

export const RSA_MIN_MODULUS_BITS = 512;
export const RSA_MAX_MODULUS_BITS = 16384;
export const DEFAULT_RSA_BITS = 2048;

const SMALLEST_DH_MODULUS = 512;
const LARGEST_DH_MODULUS = 10000;
const DEFAULT_PRIME_BITS = 2048;
const DEFAULT_SUBPRIME_BITS = 224;
const CHECK_ROUNDS = 64;

export type GeneratedKeyType = 'RSA' | 'RSA-PSS' | 'EC' | 'ED25519' | 'X25519' | 'DSA' | 'DH' | 'DHX';
export type GenerationProblem = { readonly errors: readonly QueuedError[] } | { readonly unimplemented: string };
export type GenerationProgress = (event: PrimeGenerationEvent) => void;

const KEY_TYPES: readonly GeneratedKeyType[] = ['RSA', 'RSA-PSS', 'EC', 'ED25519', 'X25519', 'DSA', 'DH', 'DHX'];
const UNIMPLEMENTED_KEY_TYPES: ReadonlySet<string> = new Set(['X448', 'ED448', 'SM2']);

const DSA_METHODS: Readonly<Record<string, DsaGenerationMethod | undefined>> = { default: undefined, fips186_2: 'fips186_2', fips186_4: 'fips186_4' };
const DH_METHODS: readonly ('generator' | DsaGenerationMethod)[] = ['generator', 'fips186_2', 'fips186_4'];
const DHX_SIZES: readonly (readonly [number, number])[] = [[1024, 160], [2048, 224], [2048, 256]];

const CONGRUENCES: Readonly<Record<number, { readonly modulus: bigint; readonly remainder: bigint }>> = {
  2: { modulus: 24n, remainder: 23n }, 5: { modulus: 60n, remainder: 59n },
};
const OTHER_CONGRUENCE = { modulus: 12n, remainder: 11n };

export const INVALID_CURVE: QueuedError = {
  code: 0x0800008d, library: 'elliptic curve routines', routine: 'group_new_from_name', reason: 'invalid curve', file: '../crypto/ec/ec_lib.c', line: 1491,
};
const INVALID_FORM: QueuedError = {
  code: 0x08000068, library: 'elliptic curve routines', routine: 'ossl_ec_group_set_params', reason: 'invalid form', file: '../crypto/ec/ec_lib.c', line: 1518,
};
const NOT_INITIALIZED = namedError(LIBRARY.evp, 'initialization error', 'gen_init', '../crypto/evp/pmeth_gn.c', 52);
const INVALID_VALUE = namedError(LIBRARY.evp, 'invalid value', 'fix_dh_nid5114', '../crypto/evp/ctrl_params_translate.c', 1141);

const NEGATIVE_VALUE = {
  code: 0x0780007a, library: 'common libcrypto routines', routine: 'prepare_from_text', reason: 'invalid negative value', file: '../crypto/params_from_text.c', line: 62,
} as const;

const rsaKeyError = (code: number, reason: string, line: number): QueuedError => ({ code, library: 'rsa routines', routine: 'rsa_multiprime_keygen', reason, file: '../crypto/rsa/rsa_gen.c', line });

export function rsaShapeProblem(bits: number, { exponent = PUBLIC_EXPONENT, primes = 2 }: RsaKeyShape): GenerationProblem | null {
  if (exponent <= 1n || exponent % 2n === 0n) return { errors: [rsaKeyError(0x020000b2, 'pub exponent out of range', 96)] };
  return primes < 2 || primes > largestPrimeCount(bits) ? { errors: [rsaKeyError(0x020000a5, 'key prime num invalid', 102)] } : null;
}

const PSS_OPTIONS: Readonly<Record<string, keyof PssRestrictions>> = {
  rsa_pss_keygen_md: 'digest', rsa_pss_keygen_mgf1_md: 'maskDigest', rsa_pss_keygen_saltlen: 'saltLength',
};

const pssCommandRefused = (name: string, value: string): QueuedError => namedError(
  LIBRARY.evp, 'command not supported', 'default_fixup_args', '../crypto/evp/ctrl_params_translate.c', 580, `[action:2, state:4] name=${name}, value=${value}`,
);

const isRsa = (type: GeneratedKeyType): boolean => type === 'RSA' || type === 'RSA-PSS';

const passedInvalidArgument = (routine: string, file: string, line: number): QueuedError => ({
  code: 0x1c880106, library: 'Provider routines', routine, reason: 'passed invalid argument', file: `../providers/implementations/keymgmt/${file}`, line,
});

const modulusError = (code: number, reason: string, line: number): QueuedError =>
  ({ code: 0x02800000 + code, library: 'Diffie-Hellman routines', routine: 'dh_builtin_genparams', reason, file: '../crypto/dh/dh_gen.c', line });

export function generateSafePrimeParameters(
  bits: number, generator: number, random: (length: number) => Uint8Array, progress: GenerationProgress,
): DhParameters | GenerationProblem {
  if (bits > LARGEST_DH_MODULUS) return { errors: [modulusError(0x67, 'modulus too large', 163)] };
  if (bits < SMALLEST_DH_MODULUS) return { errors: [modulusError(0x7e, 'modulus too small', 168)] };
  if (generator <= 1) return { errors: [modulusError(0x65, 'bad generator', 189)] };
  const congruence = CONGRUENCES[generator] ?? OTHER_CONGRUENCE;
  const published = [...MODP_GROUPS.keys()].map((id) => modpGroup(id)!).find((group) => group.bits === bits && group.prime % congruence.modulus === congruence.remainder);
  if (published !== undefined) {
    progress(0);
    for (let round = 0; round < CHECK_ROUNDS; round++) { progress(1); progress(1); progress(2); }
    return { prime: published.prime, generator: BigInt(generator) };
  }
  if (bits > LARGEST_COMPUTED_SAFE_PRIME) return { unimplemented: `a ${bits} bit safe prime` };
  return { prime: generatePrime(bits, { safe: true, congruence, random, progress }), generator: BigInt(generator) };
}

type EllipticParameters = Extract<KeyParameters, { readonly kind: 'EC' }>;

export function ellipticKeyPair({ curve, encoding }: EllipticParameters): PkiKeyPair | null {
  return curve.engine === null ? null : PkiKeyPair.generate('ecdsa', undefined, undefined, curve.engine, generatedKeyEncoding(encoding));
}

interface GeneratedDomain { readonly kind: 'DSA'; readonly domain: DsaDomain; readonly proof: DsaGenerationProof }

interface Settings {
  bits: number;
  shape: RsaKeyShape;
  pss: PssRestrictions | null;
  subprimeBits: number;
  curve: string | null;
  parametersEncoding: string;
  digest: string | null;
  method: DsaGenerationMethod | 'generator' | undefined;
  generator: number;
  group: ModpGroup | null;
}

export class KeyGeneration {
  private readonly settings: Settings = {
    bits: DEFAULT_PRIME_BITS, shape: {}, pss: null, subprimeBits: DEFAULT_SUBPRIME_BITS, curve: null, parametersEncoding: 'named_curve', digest: null, method: undefined, generator: 2, group: null,
  };

  private constructor(readonly type: GeneratedKeyType, private readonly forParameters: boolean, private readonly given: KeyParameters | null) {}

  static named(name: string, forParameters = false): KeyGeneration | GenerationProblem {
    const wanted = name.toUpperCase();
    if (UNIMPLEMENTED_KEY_TYPES.has(wanted)) return { unimplemented: name };
    const type = KEY_TYPES.find((candidate) => candidate === wanted);
    if (type === undefined) return { errors: [fetchUnsupported(`${name} : 0`, '<null>')] };
    return forParameters && isRsa(type) ? { errors: [NOT_INITIALIZED] } : new KeyGeneration(type, forParameters, null);
  }

  static from(parameters: KeyParameters): KeyGeneration {
    const type = parameters.kind === 'DH' && parameters.parameters.subprime !== undefined ? 'DHX' : parameters.kind;
    return new KeyGeneration(type, false, parameters);
  }

  useSize(bits: number): GenerationProblem | null {
    this.settings.bits = bits;
    if (!isRsa(this.type)) return null;
    if (bits < RSA_MIN_MODULUS_BITS) return { errors: [KEY_SIZE_TOO_SMALL] };
    return bits > RSA_MAX_MODULUS_BITS ? { unimplemented: `${bits}` } : null;
  }

  set(given: string): GenerationProblem | null {
    const colon = given.indexOf(':');
    if (colon < 0) return { errors: [] };
    const [name, value] = [given.slice(0, colon), given.slice(colon + 1)];
    const outcome = this.applied(name, value, given);
    return outcome === undefined ? { errors: [controlNotSupported(name, value)] } : outcome;
  }

  private applied(name: string, value: string, given: string): GenerationProblem | null | undefined {
    switch (this.type) {
      case 'RSA': return name in PSS_OPTIONS ? { errors: [pssCommandRefused(name, value)] } : this.setRsa(name, value, given);
      case 'RSA-PSS': return name in PSS_OPTIONS ? this.setPss(name, value) : this.setRsa(name, value, given);
      case 'EC': return this.setCurve(name, value);
      case 'DSA': return this.forParameters ? this.setDsa(name, value) : undefined;
      case 'DH': case 'DHX': return this.setDh(name, value);
      default: return undefined;
    }
  }

  keyPair(random: (length: number) => Uint8Array, progress?: GenerationProgress): PkiKeyPair | GenerationProblem {
    const { settings, given } = this;
    switch (this.type) {
      case 'RSA': case 'RSA-PSS': return rsaShapeProblem(settings.bits, settings.shape)
        ?? PkiKeyPair.ofRsaShape(settings.bits, settings.shape, progress, this.type === 'RSA' ? undefined : { restrictions: settings.pss });
      case 'ED25519': return PkiKeyPair.generate('ed25519');
      case 'X25519': return PkiKeyPair.ofX25519(random);
      case 'EC': {
        const parameters = given?.kind === 'EC' ? given : this.ellipticParameters();
        if (!('curve' in parameters)) return parameters;
        return ellipticKeyPair(parameters) ?? { unimplemented: `ec_paramgen_curve:${parameters.curve.name}` };
      }
      case 'DSA': return given?.kind === 'DSA' ? PkiKeyPair.ofDsaDomain(given.domain, random) : { errors: [] };
      default: {
        const parameters = given?.kind === 'DH' ? given.parameters : settings.group === null ? null : this.groupParameters(settings.group);
        return parameters === null ? { errors: [] } : PkiKeyPair.ofDhParameters(parameters, random);
      }
    }
  }

  parameters(random: (length: number) => Uint8Array, progress: GenerationProgress): KeyParameters | GenerationProblem | null {
    const { settings } = this;
    switch (this.type) {
      case 'EC': return this.ellipticParameters();
      case 'DSA': return this.generatedDomain(random, progress);
      case 'DH': case 'DHX': {
        if (settings.group !== null) return { kind: 'DH', parameters: this.groupParameters(settings.group) };
        const method = settings.method ?? (this.type === 'DHX' ? 'fips186_2' : 'generator');
        if (method === 'generator') {
          const made = generateSafePrimeParameters(settings.bits, settings.generator, random, progress);
          return 'prime' in made ? { kind: 'DH', parameters: made } : made;
        }
        if (method === 'fips186_4' && !DHX_SIZES.some(([prime, subprime]) => prime === settings.bits && subprime === settings.subprimeBits)) return { errors: [] };
        const made = this.generatedDomain(random, progress, method);
        if (!('domain' in made)) return made;
        const { p, q, g } = made.domain;
        return { kind: 'DH', parameters: { prime: p, generator: g, subprime: q }, proof: made.proof };
      }
      default: return null;
    }
  }

  private groupParameters({ prime, generator, ...group }: ModpGroup): DhParameters {
    const subprime = 'subprime' in group ? group.subprime as bigint : (prime - 1n) / 2n;
    return { prime, generator, ...(this.type === 'DHX' ? { subprime } : {}) };
  }

  private ellipticParameters(): EllipticParameters | GenerationProblem {
    const { curve: name, parametersEncoding } = this.settings;
    const curve = name === null ? null : openSslCurve(name);
    if (curve === null) return { errors: name === null ? [] : [INVALID_CURVE] };
    if (!isParameterEncoding(parametersEncoding)) return { errors: [INVALID_FORM] };
    const explicit = parametersEncoding === 'explicit';
    if (explicit && curve.engine === null) return { unimplemented: `explicit parameters of ${curve.name}` };
    return { kind: 'EC', curve, encoding: { ...NAMED_CURVE_ENCODING, explicit } };
  }

  private generatedDomain(
    random: (length: number) => Uint8Array, progress: GenerationProgress, method = this.settings.method as DsaGenerationMethod | undefined,
  ): GeneratedDomain | GenerationProblem {
    const { bits, subprimeBits, digest } = this.settings;
    const chosen = digest === null ? undefined : findDigest(digest)?.hash;
    if (digest !== null && chosen === undefined) return { errors: [fetchUnsupported(`${digest} : 0`, '<null>')] };
    const made = generateDsaDomain({ primeBits: bits, subprimeBits, method, digest: chosen, random, progress });
    return made === null ? { errors: [] } : { kind: 'DSA', domain: { p: made.p, q: made.q, g: made.g }, proof: made.proof };
  }

  private setRsa(name: string, value: string, given: string): GenerationProblem | null | undefined {
    if (name === 'rsa_keygen_bits') return /^\d+$/.test(value) ? this.accepted(this.useSize(Number(value)), given) : { errors: [] };
    if (name === 'rsa_keygen_pubexp') {
      if (value.startsWith('-')) return { errors: [NEGATIVE_VALUE] };
      if (!/^(0x[\da-f]+|\d+)$/i.test(value)) return { errors: [] };
      this.settings.shape = { ...this.settings.shape, exponent: BigInt(value) };
      return null;
    }
    if (name === 'rsa_keygen_primes') return this.setNumber((primes) => { this.settings.shape = { ...this.settings.shape, primes }; }, value);
    return undefined;
  }

  private setPss(name: string, value: string): GenerationProblem | null {
    const field = PSS_OPTIONS[name];
    const restrict = (restriction: Partial<PssRestrictions>): null => {
      this.settings.pss = { ...DEFAULT_PSS_RESTRICTIONS, ...this.settings.pss, ...restriction };
      return null;
    };
    if (field === 'saltLength') return /^\d+$/.test(value) ? restrict({ saltLength: Number(value) }) : { errors: [] };
    const digest = findDigest(value);
    return digest === null ? { errors: [fetchUnsupported(`${value} : 0`, '<null>')] } : restrict({ [field]: digest.rsaName });
  }

  private accepted(problem: GenerationProblem | null, given: string): GenerationProblem | null {
    return problem !== null && 'unimplemented' in problem ? { unimplemented: given } : problem;
  }

  private setCurve(name: string, value: string): GenerationProblem | null | undefined {
    if (name === 'ec_paramgen_curve') { this.settings.curve = value; return null; }
    if (name === 'ec_param_enc') {
      this.settings.parametersEncoding = value;
      return null;
    }
    return undefined;
  }

  private setNumber(apply: (value: number) => void, value: string): GenerationProblem | null {
    if (!/^\d+$/.test(value)) return { errors: [] };
    apply(Number(value));
    return null;
  }

  private setDsa(name: string, value: string): GenerationProblem | null | undefined {
    const { settings } = this;
    if (name === 'dsa_paramgen_bits' || name === 'pbits') return this.setNumber((bits) => { settings.bits = bits; }, value);
    if (name === 'dsa_paramgen_q_bits' || name === 'qbits') return this.setNumber((bits) => { settings.subprimeBits = bits; }, value);
    if (name === 'dsa_paramgen_md' || name === 'digest') { settings.digest = value; return null; }
    if (name !== 'type') return undefined;
    if (!(value in DSA_METHODS)) return { errors: [passedInvalidArgument('dsa_gen_set_params', 'dsa_kmgmt.c', 476)] };
    settings.method = DSA_METHODS[value];
    return null;
  }

  private setDh(name: string, value: string): GenerationProblem | null | undefined {
    const { settings } = this;
    if (name === 'group' || name === 'dh_param') return this.useGroup(groupNamed(value), passedInvalidArgument('dh_gen_common_set_params', 'dh_kmgmt.c', 551));
    if (name === 'dh_rfc5114') return this.useGroup(RFC5114_GROUPS[Number.parseInt(value, 10) - 1], INVALID_VALUE);
    if (!this.forParameters) return undefined;
    if (name === 'dh_paramgen_prime_len' || name === 'pbits') return this.setNumber((bits) => { settings.bits = bits; }, value);
    if (name === 'dh_paramgen_type') {
      const method = DH_METHODS[Number.parseInt(value, 10)];
      if (method === undefined) return { errors: [passedInvalidArgument('dh_gen_common_set_params', 'dh_kmgmt.c', 538)] };
      settings.method = method;
      return null;
    }
    if (this.type === 'DH' && name === 'dh_paramgen_generator') return this.setNumber((generator) => { settings.generator = generator; }, value);
    if (this.type === 'DHX' && (name === 'dh_paramgen_subprime_len' || name === 'qbits')) return this.setNumber((bits) => { settings.subprimeBits = bits; }, value);
    return undefined;
  }

  private useGroup(group: ModpGroup | undefined, refusal: QueuedError): GenerationProblem | null {
    if (group === undefined || namedGroupOf(group.prime, group.generator) === undefined) return { errors: [refusal] };
    this.settings.group = group;
    return null;
  }
}
