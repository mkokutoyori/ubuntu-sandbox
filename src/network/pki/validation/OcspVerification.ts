import { PkiKeyPair } from '../PkiKeyPair';
import { certIdIsIssuedBy, responderIdMatches, type OcspResponseMessage } from '../OcspWire';
import { responseDataOf } from '../der/OcspDer';
import type { X509Certificate } from '../X509Certificate';
import { EXTENDED_KEY_USAGE_OIDS } from '../der/X509Der';
import { EXTENSION_OID, factsOf } from './CertificateFacts';
import { PathValidation, type PathParameters, type PathSources } from './PathValidation';
import { trustVerdict } from './purposes';
import type { VerifyErrorCode } from './verificationErrors';

export interface OcspVerificationFlags {
  readonly trustOther?: boolean;
  readonly skipSignature?: boolean;
  readonly skipCertificate?: boolean;
  readonly skipChainMaterial?: boolean;
  readonly skipCertificateChecks?: boolean;
  readonly skipExplicit?: boolean;
  readonly ignoreEmbedded?: boolean;
}

export type OcspProblem = 'signer-not-found' | 'no-revocation-data' | 'missing-signing-usage' | 'root-not-trusted';

export type OcspRefusal =
  | { readonly kind: 'policy'; readonly problems: readonly OcspProblem[] }
  | { readonly kind: 'signature'; readonly signer: X509Certificate }
  | { readonly kind: 'certificate'; readonly error: VerifyErrorCode };

export interface OcspVerificationInput {
  readonly response: OcspResponseMessage;
  readonly others: readonly X509Certificate[];
  readonly store: Pick<PathSources, 'store' | 'storedLists'>;
  readonly parameters: PathParameters;
  readonly flags: OcspVerificationFlags;
}

const refused = (...problems: readonly OcspProblem[]): OcspRefusal => ({ kind: 'policy', problems });

type IssuerMatch = 'accepted' | 'no-revocation-data' | 'missing-signing-usage' | 'other';

function issuerMatch(response: OcspResponseMessage, chain: readonly X509Certificate[]): IssuerMatch {
  const ids = response.singles.map(({ certId }) => certId);
  if (ids.length === 0) return 'no-revocation-data';
  const [first] = ids;
  const different = ids.find((id) => id.issuerNameHash !== first.issuerNameHash || id.issuerKeyHash !== first.issuerKeyHash);
  if (different !== undefined && different.hashAlgorithm === first.hashAlgorithm) return 'other';
  const issuedBy = (candidate: X509Certificate): boolean => ids.every((id) => certIdIsIssuedBy(id, candidate));
  if (chain.length > 1 && issuedBy(chain[1])) {
    return factsOf(chain[0]).extendedKeyUsages?.includes(EXTENDED_KEY_USAGE_OIDS.OCSPSigning) === true ? 'accepted' : 'missing-signing-usage';
  }
  return issuedBy(chain[0]) ? 'accepted' : 'other';
}

export function basicResponseRefusal({ response, others, store, parameters, flags }: OcspVerificationInput): OcspRefusal | null {
  const embedded = response.responderCertificates ?? [];
  const matches = (candidate: X509Certificate): boolean => responderIdMatches(response.responder, candidate);
  const given = others.find(matches);
  const signer = given ?? (flags.ignoreEmbedded === true ? undefined : embedded.find(matches));
  if (signer === undefined) return refused('signer-not-found');
  const { signature, signatureAlgorithm } = response;
  if (flags.skipSignature !== true && (signature === undefined || !PkiKeyPair.verify(signer.publicKey, responseDataOf(response), signature, signatureAlgorithm))) {
    return { kind: 'signature', signer };
  }
  if (flags.skipCertificate === true || (given !== undefined && flags.trustOther === true)) return null;
  const { revocation, ...unrevoked } = parameters;
  const checksLists = revocation !== undefined && !factsOf(signer).extensions.some(({ oid }) => oid === EXTENSION_OID.ocspNoCheck);
  const path = new PathValidation(signer, {
    ...store, untrusted: flags.skipChainMaterial === true ? [] : [...embedded, ...others], lists: [],
  }, { ...unrevoked, ...(checksLists ? { revocation } : {}), purpose: parameters.purpose ?? 'ocsphelper' }).validate();
  if (!path.accepted) return { kind: 'certificate', error: path.error };
  if (flags.skipCertificateChecks === true) return null;
  const match = issuerMatch(response, path.chain);
  if (match === 'accepted') return null;
  if (match === 'no-revocation-data') return refused(match);
  const problems: readonly OcspProblem[] = match === 'missing-signing-usage' ? [match] : [];
  if (flags.skipExplicit === true) return refused(...problems);
  return trustVerdict(factsOf(path.chain[path.chain.length - 1]), 'ocspSigning', false) === 'trusted' ? null : refused(...problems, 'root-not-trusted');
}
