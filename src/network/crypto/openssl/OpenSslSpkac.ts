import { CommandSession, resultOf } from './CommandSession';
import { chosenSignatureAlgorithm } from './OpenSslCertificateSigning';
import { configString, readConfiguration } from './OpenSslConfig';
import { findDigest } from './OpenSslDigests';
import { withErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { finishWith, outputRefusal } from './OpenSslIo';
import { loadPrivateKey, passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import { publicKeyText } from './KeyText';
import { parseCommandLine, type CommandLine } from './OpenSslOptions';
import { colonHexLines, signatureName } from './OpenSslText';
import { decodeSpkac, encodeSpkac, signSpkac, spkacIsValid, type SignedPublicKey } from './Spkac';
import { SPKAC_OPTIONS } from './UtilityOptionTables';
import { publicKeyOf } from '@/network/pki/PkiKeyPair';
import { publicKeyToPem } from '@/network/pki/pem';
import { signatureToDer } from '@/network/pki/der/X509Der';

const KEY_ALGORITHM_NAMES: Readonly<Record<string, string>> = { rsa: 'rsaEncryption', ecdsa: 'id-ecPublicKey' };

const NOT_AN_SPKI: readonly QueuedError[] = [
  { code: 0x068000a8, library: 'asn1 encoding routines', routine: 'asn1_check_tlen', reason: 'wrong tag', file: '../crypto/asn1/tasn_dec.c', line: 1156 },
  {
    code: 0x0688010a, library: 'asn1 encoding routines', routine: 'asn1_item_embed_d2i', reason: 'nested asn1 error', file: '../crypto/asn1/tasn_dec.c', line: 322,
    data: 'Type=NETSCAPE_SPKI',
  },
];

function spkacText(spkac: SignedPublicKey): string {
  const { publicKey, challenge, signatureAlgorithm, signature } = spkac;
  return [
    'Netscape SPKI:', `  Public Key Algorithm: ${KEY_ALGORITHM_NAMES[publicKey.algorithm] ?? publicKey.algorithm.toUpperCase()}`,
    ...publicKeyText(publicKey).map((row) => `    ${row}`), ...(challenge === '' ? [] : [`  Challenge String: ${challenge}`]),
    `  Signature Algorithm: ${signatureName(signatureAlgorithm)}`, ...colonHexLines(signatureToDer(signatureAlgorithm, signature), 18, '      '),
  ].map((row) => `${row}\n`).join('');
}

class SignedPublicKeyCommand extends CommandSession {
  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine) { super(); }

  run(): OpenSslResult {
    const { line, host } = this;
    if (line.rest.length > 0) return line.usageError();
    const source = line.value('passin');
    const passPhrase = passPhraseSource(host, source);
    if (passPhrase.ok === false) return this.refuse(passPhraseFailure(host, source!, 'Error getting password', passPhrase.error));
    const key = line.value('key');
    if (key !== undefined) return this.created(key, passPhrase.value);
    const spkac = this.read();
    const target = { path: line.value('out'), mode: 'text' as const };
    const refusal = outputRefusal(host, target);
    if (refusal !== null) this.refuse(refusal);
    const text = line.has('noout') ? '' : spkacText(spkac);
    if (line.has('verify')) {
      if (!spkacIsValid(spkac)) return finishWith(host, target, text, 'Signature Failure', 1);
      this.say('Signature OK');
    }
    return finishWith(host, target, `${text}${line.has('pubkey') ? publicKeyToPem(spkac.publicKey) : ''}`, this.messages.join('\n'));
  }

  private created(path: string, passPhrase: string | null): OpenSslResult {
    const { line, host } = this;
    const digest = line.value('digest') ?? 'md5';
    if (findDigest(digest) === null) this.refuse(`spkac: Unknown option or message digest: ${digest}`);
    const key = this.obtained(loadPrivateKey(host, path === '-' ? undefined : path, passPhrase));
    const algorithm = chosenSignatureAlgorithm(host, { key, digest, options: [] });
    if (algorithm.ok === false || (key.algorithm !== 'rsa' && line.value('digest') === undefined)) return this.refuse('Error signing SPKAC');
    const target = { path: line.value('out'), mode: 'text' as const };
    const refusal = outputRefusal(host, target);
    if (refusal !== null) this.refuse(refusal);
    const spkac = signSpkac({ privateKey: key, publicKey: publicKeyOf(key) }, line.value('challenge') ?? '', algorithm.value);
    return finishWith(host, target, `SPKAC=${encodeSpkac(spkac)}\n`);
  }

  private read(): SignedPublicKey {
    const { line, host } = this;
    const path = line.value('in');
    const configuration = readConfiguration(host, 'spkac', path ?? '-');
    if (configuration.ok === false) return this.refuse(configuration.error.startsWith("Can't open") ? configuration.error : configuration.error.split('\n')[0]);
    const name = line.value('spkac') ?? 'SPKAC';
    const section = line.value('spksect') ?? 'default';
    const text = configString(configuration.value, section, name);
    if (text === undefined) {
      return this.refuse(withErrors(host, `Can't find SPKAC called "${name}"`, [{
        code: 0x0700006c, library: 'configuration file routines', routine: 'NCONF_get_string', reason: 'no value', file: '../crypto/conf/conf_lib.c', line: 315,
        data: `group=${section} name=${name}`,
      }]));
    }
    return decodeSpkac(text) ?? this.refuse(withErrors(host, 'Error loading SPKAC', NOT_AN_SPKI));
  }
}

export function runSpkac(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(SPKAC_OPTIONS, argv);
  return parsed.ok === false ? parsed.result : resultOf(() => new SignedPublicKeyCommand(host, parsed.line).run());
}
