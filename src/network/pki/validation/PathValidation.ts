import { keyPermitted, signaturePermitted } from '@/network/tls/legacy/securityPolicy';
import { PkiKeyPair } from '../PkiKeyPair';
import { tbsPayload, type X509Certificate } from '../X509Certificate';
import type { CertificateRevocationList } from '../CertificateRevocationList';
import { canonicalNameBytes } from '../der/DistinguishedName';
import { bytesToHex } from '@/crypto/encoding';
import { children, der, oidValue, parseDer } from '../der/Asn1';
import {
  ALL_REASONS, authorityKeyMismatch, factsOf, issuanceProblem, KEY_USAGE, lacksUsage, signingRefusal, type CertificateFacts,
} from './CertificateFacts';
import { crlFactsOf, listedStatus, type CrlFacts } from './CrlFacts';
import { DanePolicy, type DaneMatch, type DaneRecord } from './dane';
import { commonNamesVerdict, constrainedNamesVerdict, hasDnsName, nameEntryCount } from './nameConstraints';
import { evaluatePolicies, hasInvalidPolicy, type PolicyOutcome } from './policyTree';
import { presentedHost, presentsAddress, presentsMailbox } from './presentedIdentity';
import { authorityGrade, purposeGrade, purposeNamed, trustVerdict, type PurposeName, type TrustSetting, type TrustVerdict } from './purposes';
import { completesBase, coveredReasons } from './revocationScope';
import { suiteBChainProblem, suiteBListProblem, type SuiteBLevel } from './suiteB';
import { VERIFY_ERROR, type VerifyErrorCode } from './verificationErrors';

export interface PathParameters {
  readonly now: number | null;
  readonly purpose?: PurposeName;
  readonly trust?: TrustSetting;
  readonly depth?: number;
  readonly securityLevel?: number;
  readonly host?: string;
  readonly mailbox?: string;
  readonly address?: string;
  readonly revocation?: 'leaf' | 'chain';
  readonly policies?: readonly string[];
  readonly suiteB?: SuiteBLevel;
  readonly ignoreCritical?: boolean;
  readonly policyCheck?: boolean;
  readonly explicitPolicy?: boolean;
  readonly inhibitAny?: boolean;
  readonly inhibitMapping?: boolean;
  readonly notifyPolicy?: boolean;
  readonly strict?: boolean;
  readonly extendedCrl?: boolean;
  readonly deltas?: boolean;
  readonly checkSelfSignature?: boolean;
  readonly partialChain?: boolean;
  readonly proxyCertificates?: boolean;
  readonly distinguishedSigner?: boolean;
  readonly dane?: { readonly records: readonly DaneRecord[]; readonly checksEndEntityName: boolean };
}

export interface PathSources {
  readonly store: readonly X509Certificate[];
  readonly trusted?: readonly X509Certificate[];
  readonly untrusted: readonly X509Certificate[];
  readonly lists: readonly CertificateRevocationList[];
  readonly storedLists?: (certificate: X509Certificate) => readonly CertificateRevocationList[];
}

export interface PathEvent {
  readonly kind: 'failure' | 'success' | 'policy';
  readonly error: VerifyErrorCode;
  readonly depth: number;
  readonly certificate: X509Certificate | null;
  readonly revocationPath: boolean;
  readonly policy: PolicyOutcome | null;
}

export type PathCallback = (event: PathEvent) => boolean;

export interface PathResult {
  readonly accepted: boolean;
  readonly error: VerifyErrorCode;
  readonly depth: number;
  readonly certificate: X509Certificate | null;
  readonly chain: readonly X509Certificate[];
  readonly untrustedCount: number;
  readonly policy: PolicyOutcome | null;
  readonly revocationList: RefusedList | null;
  readonly peerName: string | null;
  readonly daneMatch: DaneMatch | null;
}

export interface RefusedList { readonly list: CertificateRevocationList; readonly signer: X509Certificate }

const DEFAULT_DEPTH = 100;

const SCORE = { noCritical: 0x100, scope: 0x080, time: 0x040, issuerName: 0x020, authorityKey: 0x004, issuerCertificate: 0x018, samePath: 0x008, deltaTime: 0x002 } as const;
const VALID_SCORE = SCORE.noCritical | SCORE.time | SCORE.scope;

const DATE_ERRORS: ReadonlySet<VerifyErrorCode> = new Set([
  VERIFY_ERROR.ERROR_IN_CERT_NOT_BEFORE_FIELD, VERIFY_ERROR.CERT_NOT_YET_VALID, VERIFY_ERROR.ERROR_IN_CERT_NOT_AFTER_FIELD, VERIFY_ERROR.CERT_HAS_EXPIRED,
]);

class Interrupted extends Error {}

interface ChosenList {
  readonly list: CrlFacts;
  readonly delta: CrlFacts | null;
  readonly issuer: CertificateFacts | null;
  readonly score: number;
  readonly reasons: number;
}

const wholeSeconds = (now: number): number => Math.floor(now / 1000) * 1000;

export class PathValidation {
  private readonly chain: CertificateFacts[];
  private untrustedCount = 1;
  private error: VerifyErrorCode = VERIFY_ERROR.OK;
  private depth = 0;
  private current: CertificateFacts | null;
  private policy: PolicyOutcome | null = null;
  private refusedList: RefusedList | null = null;
  private peerName: string | null = null;
  private readonly dane: DanePolicy | null;
  private bareAuthority = false;
  private readonly now: number | null;
  private readonly trustSetting: TrustSetting;
  private readonly untrusted: readonly CertificateFacts[];
  private readonly trusted: readonly CertificateFacts[];

  constructor(
    certificate: X509Certificate, private readonly sources: PathSources, private readonly parameters: PathParameters,
    private readonly callback: PathCallback = ({ kind }) => kind !== 'failure', private readonly parent: PathValidation | null = null,
  ) {
    this.chain = [factsOf(certificate)];
    this.current = this.chain[0];
    this.now = parameters.now === null ? null : wholeSeconds(parameters.now);
    this.trustSetting = parameters.trust ?? (parameters.purpose === undefined ? 'default' : purposeNamed(parameters.purpose).trust);
    this.dane = parent !== null || parameters.dane === undefined ? null : new DanePolicy(parameters.dane.records, parameters.dane.checksEndEntityName);
    this.untrusted = [...(this.dane?.certificates ?? []), ...sources.untrusted].map(factsOf);
    this.trusted = (parent === null ? sources.trusted ?? sources.store : sources.store).map(factsOf);
  }

  validate(): PathResult {
    let accepted: boolean;
    try {
      this.run();
      accepted = true;
    } catch (problem) {
      if (!(problem instanceof Interrupted)) throw problem;
      accepted = false;
    }
    if (!accepted && this.error === VERIFY_ERROR.OK) this.error = VERIFY_ERROR.UNSPECIFIED;
    return {
      accepted, error: this.error, depth: this.depth, certificate: this.current?.certificate ?? null, chain: this.chain.map(({ certificate }) => certificate),
      untrustedCount: this.untrustedCount, policy: this.policy, revocationList: this.refusedList, peerName: this.peerName, daneMatch: this.dane?.match ?? null,
    };
  }

  private run(): void {
    this.failWhen(!keyPermitted(this.level, this.chain[0].certificate.publicKey), VERIFY_ERROR.EE_KEY_TOO_SMALL, 0);
    if (this.dane !== null && this.settledByDane(this.dane)) return;
    this.buildChain();
    this.checkExtensions();
    this.checkSecurityLevel();
    this.checkIdentity();
    this.checkRevocation();
    this.checkSuiteB();
    this.checkSignaturesAndDates();
    this.checkNameConstraints();
    if (this.parameters.policyCheck === true || this.parameters.explicitPolicy === true || this.parameters.inhibitAny === true
      || this.parameters.inhibitMapping === true || (this.parameters.policies ?? []).length > 0) this.checkPolicies();
  }

  private settledByDane(dane: DanePolicy): boolean {
    const [leaf] = this.chain;
    if (dane.matches(leaf.certificate, 0, 1)) {
      this.checkSuiteB();
      if (dane.checksEndEntityName) this.checkIdentity();
      this.depth = 0;
      this.current = leaf;
      if (!this.emit('success')) throw new Interrupted();
      return true;
    }
    if (dane.namesAuthorities || dane.match !== null) return false;
    this.checkSuiteB();
    this.fail(VERIFY_ERROR.DANE_NO_MATCH, 0);
    return true;
  }

  private namedByDane(depth: number): boolean {
    if (this.dane?.namesAuthorities !== true || depth === 0 || depth >= this.chain.length) return false;
    if (!this.dane.matches(this.chain[depth].certificate, depth, this.untrustedCount)) return false;
    this.untrustedCount = Math.max(1, depth - 1);
    return true;
  }

  private signedByDaneKey(): boolean {
    const top = this.chain[this.untrustedCount - 1]?.certificate;
    if (this.dane === null || top === undefined) return false;
    const signed = this.dane.matchesKey(this.untrustedCount - 1, (key) => PkiKeyPair.verify(key, tbsPayload(top), top.signature, top.signatureAlgorithm));
    if (!signed) return false;
    this.bareAuthority = true;
    this.chain.length = this.untrustedCount;
    return true;
  }

  private get level(): number {
    return Math.max(0, this.parameters.securityLevel ?? 0);
  }

  private emit(kind: PathEvent['kind']): boolean {
    return this.callback({
      kind, error: this.error, depth: this.depth, certificate: this.current?.certificate ?? null, revocationPath: this.parent !== null, policy: this.policy,
    });
  }

  private fail(error: VerifyErrorCode, depth = this.depth, certificate: CertificateFacts | undefined = this.chain[depth]): void {
    this.depth = depth;
    this.current = certificate ?? null;
    if (error !== VERIFY_ERROR.OK) this.error = error;
    if (!this.emit('failure')) throw new Interrupted();
  }

  private failWhen(condition: boolean, error: VerifyErrorCode, depth: number, certificate?: CertificateFacts): void {
    if (condition) this.fail(error, depth, certificate);
  }

  private abort(error: VerifyErrorCode): never {
    this.error = error;
    throw new Interrupted();
  }

  private isCurrent({ certificate }: CertificateFacts): boolean {
    return this.now === null || (certificate.notBefore <= this.now && certificate.notAfter > this.now);
  }

  private issued(subject: CertificateFacts, issuer: CertificateFacts): boolean {
    const problem = issuanceProblem(issuer, subject);
    if (problem !== null && problem !== VERIFY_ERROR.SUBJECT_ISSUER_MISMATCH) this.error = problem;
    return problem === null;
  }

  private findIssuer(candidates: readonly CertificateFacts[], subject: CertificateFacts, excluded: readonly CertificateFacts[]): CertificateFacts | null {
    let latest: CertificateFacts | null = null;
    for (const issuer of candidates) {
      if (!this.issued(subject, issuer)) continue;
      const repeated = excluded.some(({ identity }) => identity === issuer.identity);
      if (repeated && !(subject.selfIssued && excluded.length === 1)) continue;
      if (this.isCurrent(issuer)) return issuer;
      if (latest === null || issuer.certificate.notAfter > latest.certificate.notAfter) latest = issuer;
    }
    return latest;
  }

  private checkTrust(untrustedCount: number): TrustVerdict {
    if (untrustedCount > 0 && this.namedByDane(untrustedCount)) return 'trusted';
    const verdict = this.storeTrust(untrustedCount);
    return verdict === 'trusted' && this.dane !== null && !this.dane.notePkixTrust(untrustedCount) ? 'untrusted' : verdict;
  }

  private storeTrust(untrustedCount: number): TrustVerdict {
    for (let depth = untrustedCount; depth < this.chain.length; depth++) {
      const verdict = trustVerdict(this.chain[depth], this.trustSetting, true);
      if (verdict === 'trusted') return verdict;
      if (verdict === 'rejected') return this.rejected(depth);
    }
    if (this.parameters.partialChain !== true) return 'untrusted';
    if (untrustedCount < this.chain.length) return 'trusted';
    const held = this.trusted.find(({ identity }) => identity === this.chain[0].identity);
    if (held === undefined) return 'untrusted';
    if (trustVerdict(held, this.trustSetting, true) === 'rejected') return this.rejected(0);
    this.chain[0] = held;
    this.untrustedCount = 0;
    return 'trusted';
  }

  private rejected(depth: number): TrustVerdict {
    this.fail(VERIFY_ERROR.CERT_REJECTED, depth);
    return 'untrusted';
  }

  private buildChain(): void {
    const previousError = this.error;
    const maximum = (this.parameters.depth ?? DEFAULT_DEPTH) + 1;
    const spare = [...this.untrusted];
    let trust: TrustVerdict = 'untrusted';
    let searchesUntrusted = true;
    const usesStore = this.dane?.usesStore !== false;
    for (;;) {
      const count = this.chain.length;
      const top = this.chain[count - 1];
      this.depth = count - 1;
      if (top.invalid) this.abort(VERIFY_ERROR.UNSPECIFIED);
      const issuer = count > maximum || !usesStore ? null : this.findIssuer(this.trusted, top, []);
      const usable = issuer !== null && (!top.selfSigned || issuer.identity === top.identity);
      if (usable) {
        let untrusted = count;
        if (top.selfSigned) {
          untrusted = count - 1;
          this.untrustedCount = untrusted;
          this.chain[untrusted] = issuer;
        } else this.chain.push(issuer);
        searchesUntrusted = false;
        trust = this.checkTrust(untrusted);
        if (trust !== 'untrusted') break;
        if (!issuer.selfSigned) continue;
      }
      if (!searchesUntrusted) break;
      const last = this.chain[this.chain.length - 1];
      const next = last.selfSigned || this.chain.length > maximum ? null : this.findIssuer(spare, last, this.chain);
      if (next === null) {
        searchesUntrusted = false;
        continue;
      }
      spare.splice(spare.indexOf(next), 1);
      this.chain.push(next);
      this.untrustedCount++;
      if (this.namedByDane(this.untrustedCount - 1)) {
        trust = 'trusted';
        break;
      }
    }
    if (this.chain.length <= maximum && trust === 'untrusted' && this.signedByDaneKey()) trust = 'trusted';
    if (this.chain.length <= maximum && trust === 'untrusted' && this.chain.length === this.untrustedCount) trust = this.checkTrust(this.chain.length);
    if (trust === 'trusted') this.error = previousError;
    else this.reportBrokenChain(maximum);
  }

  private reportBrokenChain(maximum: number): void {
    const top = this.chain.length - 1;
    if (DATE_ERRORS.has(this.error)) throw new Interrupted();
    if (this.error !== VERIFY_ERROR.OK) return this.fail(this.error, top);
    this.failWhen(top + 1 > maximum, VERIFY_ERROR.CERT_CHAIN_TOO_LONG, top);
    this.failWhen(this.dane?.leavesPkixBroken === true, VERIFY_ERROR.DANE_NO_MATCH, top);
    if (this.chain[top].selfSigned) return this.fail(top === 0 ? VERIFY_ERROR.DEPTH_ZERO_SELF_SIGNED_CERT : VERIFY_ERROR.SELF_SIGNED_CERT_IN_CHAIN, top);
    return this.fail(this.untrustedCount <= top ? VERIFY_ERROR.UNABLE_TO_GET_ISSUER_CERT : VERIFY_ERROR.UNABLE_TO_GET_ISSUER_CERT_LOCALLY, top);
  }

  private checkExtensions(): void {
    const { strict = false } = this.parameters;
    const purpose = this.parent === null ? this.parameters.purpose : 'crlsign';
    const proxies = this.parent === null && this.parameters.proxyCertificates === true;
    let expected: 'any' | 'authority' | 'end-entity' = 'any';
    let length = 0;
    let proxyLength = 0;
    for (const [depth, facts] of this.chain.entries()) {
      this.failWhen(this.parameters.ignoreCritical !== true && facts.unhandledCritical, VERIFY_ERROR.UNHANDLED_CRITICAL_EXTENSION, depth);
      this.failWhen(!proxies && facts.proxy !== null, VERIFY_ERROR.PROXY_CERTIFICATES_NOT_ALLOWED, depth);
      const grade = authorityGrade(facts);
      if (expected === 'any') this.failWhen(strict && grade !== 1 && grade !== 0, VERIFY_ERROR.INVALID_CA, depth);
      else if (expected === 'end-entity') this.failWhen(grade !== 0, VERIFY_ERROR.INVALID_NON_CA, depth);
      else this.failWhen(grade === 0 || ((depth + 1 < this.chain.length || strict) && grade !== 1), VERIFY_ERROR.INVALID_CA, depth);
      this.failWhen(this.chain.length > 1 && facts.certificate.publicKey.encoding?.explicit === true, VERIFY_ERROR.EC_KEY_EXPLICIT_PARAMS, depth);
      if (strict && this.chain.length > 1) this.checkStrictly(facts, depth);
      if (purpose !== undefined) this.checkPurpose(facts, depth, purpose, expected === 'authority');
      this.failWhen(depth > 1 && facts.pathLength !== null && length > facts.pathLength + proxyLength, VERIFY_ERROR.PATH_LENGTH_EXCEEDED, depth);
      if (depth > 0 && !facts.selfIssued) length++;
      if (facts.proxy === null) {
        expected = 'authority';
        continue;
      }
      if (facts.proxy.pathLength !== null) {
        this.failWhen(proxyLength > facts.proxy.pathLength, VERIFY_ERROR.PROXY_PATH_LENGTH_EXCEEDED, depth);
        proxyLength = facts.proxy.pathLength;
      }
      proxyLength++;
      expected = 'end-entity';
    }
  }

  private checkStrictly(facts: CertificateFacts, depth: number): void {
    const report = (condition: boolean, error: VerifyErrorCode): void => this.failWhen(condition, error, depth);
    const usage = facts.keyUsage ?? 0;
    const signs = (usage & KEY_USAGE.keyCertSign) !== 0;
    if (facts.pathLength !== null) {
      report(!facts.authority, VERIFY_ERROR.PATHLEN_INVALID_FOR_NON_CA);
      report(!signs, VERIFY_ERROR.PATHLEN_WITHOUT_KU_KEY_CERT_SIGN);
    }
    report(facts.authority && !facts.constraintsCritical, VERIFY_ERROR.CA_BCONS_NOT_CRITICAL);
    report(facts.authority && facts.keyUsage === null, VERIFY_ERROR.CA_CERT_MISSING_KEY_USAGE);
    report(!facts.authority && signs, VERIFY_ERROR.KU_KEY_CERT_SIGN_INVALID_FOR_NON_CA);
    const anonymous = nameEntryCount(facts.subjectNode) === 0;
    report(nameEntryCount(facts.issuerNode) === 0, VERIFY_ERROR.ISSUER_NAME_EMPTY);
    report((facts.authority || (usage & KEY_USAGE.crlSign) !== 0 || facts.alternativeNames === null) && anonymous, VERIFY_ERROR.SUBJECT_NAME_EMPTY);
    report(anonymous && facts.alternativeNames !== null && !facts.alternativeNamesCritical, VERIFY_ERROR.EMPTY_SUBJECT_SAN_NOT_CRITICAL);
    report(facts.alternativeNames?.length === 0, VERIFY_ERROR.EMPTY_SUBJECT_ALT_NAME);
    report(facts.authorityKey !== null && facts.authorityKeyCritical, VERIFY_ERROR.AUTHORITY_KEY_IDENTIFIER_CRITICAL);
    report(facts.subjectKeyId !== null && facts.subjectKeyIdCritical, VERIFY_ERROR.SUBJECT_KEY_IDENTIFIER_CRITICAL);
    if (facts.version < 3) return report(facts.extensions.length > 0, VERIFY_ERROR.EXTENSIONS_REQUIRE_VERSION_3);
    report(depth + 1 < this.chain.length && facts.authorityKey?.keyId === undefined, VERIFY_ERROR.MISSING_AUTHORITY_KEY_IDENTIFIER);
    return report(facts.authority && facts.subjectKeyId === null, VERIFY_ERROR.MISSING_SUBJECT_KEY_IDENTIFIER);
  }

  private checkPurpose(facts: CertificateFacts, depth: number, purpose: PurposeName, authority: boolean): void {
    const trust = depth >= this.untrustedCount && purpose === this.parameters.purpose ? trustVerdict(facts, this.trustSetting, false) : 'untrusted';
    if (trust === 'trusted') return;
    if (trust === 'untrusted') {
      const grade = purposeGrade(purpose, facts, authority);
      if (grade === 1 || (grade !== 0 && this.parameters.strict !== true)) return;
    }
    this.fail(VERIFY_ERROR.INVALID_PURPOSE, depth);
  }

  private checkSecurityLevel(): void {
    if (this.level === 0) return;
    this.chain.forEach(({ certificate }, depth) => {
      this.failWhen(depth > 0 && !keyPermitted(this.level, certificate.publicKey), VERIFY_ERROR.CA_KEY_TOO_SMALL, depth);
      this.failWhen(depth < this.chain.length - 1 && !signaturePermitted(this.level, certificate.signatureAlgorithm), VERIFY_ERROR.CA_MD_TOO_WEAK, depth);
    });
  }

  private checkIdentity(): void {
    const { host, mailbox, address } = this.parameters;
    const [leaf] = this.chain;
    if (host !== undefined) this.peerName = presentedHost(leaf, host);
    this.failWhen(host !== undefined && this.peerName === null, VERIFY_ERROR.HOSTNAME_MISMATCH, 0);
    this.failWhen(mailbox !== undefined && !presentsMailbox(leaf, mailbox), VERIFY_ERROR.EMAIL_MISMATCH, 0);
    this.failWhen(address !== undefined && !presentsAddress(leaf, address), VERIFY_ERROR.IP_ADDRESS_MISMATCH, 0);
  }

  private checkRevocation(): void {
    const { revocation } = this.parameters;
    if (revocation === undefined || (revocation === 'leaf' && this.parent !== null)) return;
    const last = revocation === 'chain' ? this.chain.length - 1 : 0;
    for (let depth = 0; depth <= last; depth++) {
      this.depth = depth;
      this.checkCertificateRevocation(this.chain[depth]);
    }
  }

  private failOnList(error: VerifyErrorCode): void {
    this.error = error;
    if (!this.emit('failure')) throw new Interrupted();
  }

  private checkCertificateRevocation(facts: CertificateFacts): void {
    this.current = facts;
    if (facts.proxy !== null) return;
    let reasons = 0;
    while (reasons !== ALL_REASONS) {
      const chosen = this.chooseList(facts, reasons);
      if (chosen === null) return this.failOnList(VERIFY_ERROR.UNABLE_TO_GET_CRL);
      this.checkList(chosen.list, chosen);
      let removed = false;
      if (chosen.delta !== null) {
        this.checkList(chosen.delta, chosen);
        removed = this.checkListed(chosen.delta, facts);
      }
      if (!removed) this.checkListed(chosen.list, facts);
      if (chosen.reasons === reasons) return this.failOnList(VERIFY_ERROR.UNABLE_TO_GET_CRL);
      reasons = chosen.reasons;
    }
  }

  private checkListed(list: CrlFacts, facts: CertificateFacts): boolean {
    if (this.parameters.ignoreCritical !== true && list.unhandledCritical) this.failOnList(VERIFY_ERROR.UNHANDLED_CRITICAL_CRL_EXTENSION);
    const status = listedStatus(list, facts);
    if (status === 'revoked') this.failOnList(VERIFY_ERROR.CERT_REVOKED);
    return status === 'removed';
  }

  private chooseList(facts: CertificateFacts, reasons: number): ChosenList | null {
    const given = this.sources.lists.map(crlFactsOf);
    const first = this.bestList(facts, given, reasons, null);
    if (first !== null && first.score >= VALID_SCORE) return first;
    const stored = (this.sources.storedLists?.(facts.certificate) ?? []).map(crlFactsOf);
    return this.bestList(facts, stored, first?.reasons ?? reasons, first);
  }

  private bestList(facts: CertificateFacts, lists: readonly CrlFacts[], reasons: number, before: ChosenList | null): ChosenList | null {
    let best: Omit<ChosenList, 'delta'> | null = null;
    let bestScore = before?.score ?? 0;
    for (const list of lists) {
      const scored = this.scoredList(facts, list, reasons);
      if (scored === null || scored.score < bestScore) continue;
      if (scored.score === bestScore && best !== null && list.list.thisUpdate <= best.list.list.thisUpdate) continue;
      best = scored;
      bestScore = scored.score;
    }
    if (best === null) return before;
    const delta = this.deltaFor(facts, best.list, lists);
    const currentDelta = delta !== null && this.listIsCurrent(delta);
    return { ...best, delta, score: currentDelta ? best.score | SCORE.deltaTime : best.score };
  }

  private deltaFor(facts: CertificateFacts, base: CrlFacts, lists: readonly CrlFacts[]): CrlFacts | null {
    if (this.parameters.deltas !== true || !(facts.freshestCrl || base.freshestCrl)) return null;
    return lists.find((candidate) => completesBase(candidate, base)) ?? null;
  }

  private listIsCurrent({ list }: CrlFacts): boolean {
    return this.now === null || (list.thisUpdate <= this.now && list.nextUpdate > this.now);
  }

  private scoredList(facts: CertificateFacts, list: CrlFacts, reasons: number): Omit<ChosenList, 'delta'> | null {
    const { point } = list;
    if (point?.invalid === true) return null;
    if (this.parameters.extendedCrl !== true) {
      if (point?.indirect === true || point?.someReasons === true) return null;
    } else if (point?.someReasons === true) {
      if ((point.reasons & ~reasons) === 0) return null;
    } else if (list.baseNumber !== null) return null;
    const sameIssuer = facts.issuer === list.issuer;
    if (!sameIssuer && point?.indirect !== true) return null;
    let score = (sameIssuer ? SCORE.issuerName : 0) | (list.unhandledCritical ? 0 : SCORE.noCritical) | (this.listIsCurrent(list) ? SCORE.time : 0);
    const signer = this.listSigner(list, sameIssuer);
    if (signer === null) return null;
    score |= signer.score;
    const covered = coveredReasons(facts, list, sameIssuer);
    if (covered === null) return { list, issuer: signer.issuer, score, reasons };
    return (covered & ~reasons) === 0 ? null : { list, issuer: signer.issuer, score: score | SCORE.scope, reasons: reasons | covered };
  }

  private listSigner(list: CrlFacts, sameIssuer: boolean): { readonly issuer: CertificateFacts; readonly score: number } | null {
    const next = this.depth === this.chain.length - 1 ? this.depth : this.depth + 1;
    const matches = (issuer: CertificateFacts): boolean => authorityKeyMismatch(issuer, list.authorityKey) === null;
    if (matches(this.chain[next]) && sameIssuer) return { issuer: this.chain[next], score: SCORE.authorityKey | SCORE.issuerCertificate };
    const above = this.chain.slice(next + 1).find((issuer) => issuer.subject === list.issuer && matches(issuer));
    if (above !== undefined) return { issuer: above, score: SCORE.authorityKey | SCORE.samePath };
    if (this.parameters.extendedCrl !== true) return null;
    const elsewhere = this.untrusted.find((issuer) => issuer.subject === list.issuer && matches(issuer));
    return elsewhere === undefined ? null : { issuer: elsewhere, score: SCORE.authorityKey };
  }

  private checkList(list: CrlFacts, { issuer, score }: ChosenList): void {
    const top = this.chain.length - 1;
    const signer = issuer ?? this.chain[Math.min(this.depth + 1, top)];
    if (list.baseNumber === null) {
      if (lacksUsage(signer, KEY_USAGE.crlSign)) this.failOnList(VERIFY_ERROR.KEYUSAGE_NO_CRL_SIGN);
      if ((score & SCORE.scope) === 0) this.failOnList(VERIFY_ERROR.DIFFERENT_CRL_SCOPE);
      if ((score & SCORE.samePath) === 0 && !this.listPathHolds(signer)) this.failOnList(VERIFY_ERROR.CRL_PATH_VALIDATION_ERROR);
      if (list.point?.invalid === true) this.failOnList(VERIFY_ERROR.INVALID_EXTENSION);
    }
    if ((score & SCORE.time) === 0) this.checkListDates(list, score);
    const { publicKey } = signer.certificate;
    const problem = this.parameters.suiteB === undefined ? null : suiteBListProblem(list.list, publicKey, this.parameters.suiteB);
    if (problem !== null) this.failOnList(problem);
    if (list.list.isValidSignature(publicKey)) return;
    this.refusedList = { list: list.list, signer: signer.certificate };
    this.failOnList(VERIFY_ERROR.CRL_SIGNATURE_FAILURE);
  }

  private checkListDates({ list }: CrlFacts, score: number): void {
    if (this.now === null) return;
    if (list.thisUpdate > this.now) this.failOnList(VERIFY_ERROR.CRL_NOT_YET_VALID);
    if (list.nextUpdate <= this.now && (score & SCORE.deltaTime) === 0) this.failOnList(VERIFY_ERROR.CRL_HAS_EXPIRED);
  }

  private listPathHolds(signer: CertificateFacts): boolean {
    if (this.parent !== null) return false;
    const path = new PathValidation(signer.certificate, this.sources, this.parameters, this.callback, this);
    if (!path.validate().accepted) return false;
    return path.chain[path.chain.length - 1].identity === this.chain[this.chain.length - 1].identity;
  }

  private checkSuiteB(): void {
    if (this.parameters.suiteB === undefined) return;
    const problem = suiteBChainProblem(this.chain, this.parameters.suiteB);
    if (problem !== null) this.fail(problem.error, problem.depth);
  }

  private checkSignaturesAndDates(): void {
    let depth = this.chain.length - 1;
    let issuer = this.chain[depth];
    let subject = issuer;
    this.depth = depth;
    if (!this.bareAuthority && issuanceProblem(issuer, issuer) !== null && this.parameters.partialChain !== true) {
      if (depth > 0) subject = this.chain[--depth];
      else this.fail(VERIFY_ERROR.UNABLE_TO_VERIFY_LEAF_SIGNATURE, 0);
      this.depth = depth;
    }
    for (; depth >= 0; depth--) {
      const own = subject === issuer;
      if (!own || (this.parameters.checkSelfSignature === true && issuer.selfSigned)) {
        const refusal = own && !issuer.authority ? null : signingRefusal(issuer, subject);
        if (refusal !== null) this.fail(refusal, depth + (own ? 0 : 1), issuer);
        const { certificate } = subject;
        const signed = !(depth === 0 && this.parameters.distinguishedSigner === true) && PkiKeyPair.verify(issuer.certificate.publicKey, tbsPayload(certificate), certificate.signature, certificate.signatureAlgorithm);
        this.failWhen(!signed, VERIFY_ERROR.CERT_SIGNATURE_FAILURE, depth);
      }
      if (this.now !== null) {
        this.failWhen(subject.certificate.notBefore > this.now, VERIFY_ERROR.CERT_NOT_YET_VALID, depth);
        this.failWhen(subject.certificate.notAfter <= this.now, VERIFY_ERROR.CERT_HAS_EXPIRED, depth);
      }
      this.current = subject;
      this.depth = depth;
      if (!this.emit('success')) throw new Interrupted();
      issuer = subject;
      if (depth > 0) subject = this.chain[depth - 1];
    }
  }

  private checkNameConstraints(): void {
    for (let depth = this.chain.length - 1; depth >= 0; depth--) {
      const facts = this.chain[depth];
      if (depth !== 0 && facts.selfIssued) continue;
      if (facts.proxy !== null) this.failWhen(!isProxySubject(facts), VERIFY_ERROR.PROXY_SUBJECT_NAME_VIOLATION, depth);
      for (let above = this.chain.length - 1; above > depth; above--) {
        const { nameConstraints } = this.chain[above];
        if (nameConstraints === null) continue;
        const verdict = constrainedNamesVerdict(facts, nameConstraints)
          ?? (depth === 0 && !hasDnsName(facts) ? commonNamesVerdict(facts, nameConstraints) : null);
        if (verdict !== null) this.fail(verdict, depth);
      }
    }
  }

  private checkPolicies(): void {
    if (this.parent !== null) return;
    this.policy = evaluatePolicies(this.chain, {
      explicit: this.parameters.explicitPolicy === true, inhibitAny: this.parameters.inhibitAny === true,
      inhibitMapping: this.parameters.inhibitMapping === true, accepted: this.parameters.policies ?? [],
    });
    if (this.policy.verdict === 'invalid') {
      this.chain.forEach((facts, depth) => this.failWhen(hasInvalidPolicy(facts), VERIFY_ERROR.INVALID_POLICY_EXTENSION, depth));
      return;
    }
    this.current = this.policy.verdict === 'failure' || this.parameters.notifyPolicy === true ? null : this.current;
    if (this.policy.verdict === 'failure') return this.failOnList(VERIFY_ERROR.NO_EXPLICIT_POLICY);
    if (this.parameters.notifyPolicy === true && !this.emit('policy')) throw new Interrupted();
  }
}

const COMMON_NAME = '2.5.4.3';

function isProxySubject({ subjectNode, issuerNode, issuer }: CertificateFacts): boolean {
  const sets = children(subjectNode);
  const last = children(sets[sets.length - 1] ?? parseDer(der.set()));
  if (nameEntryCount(subjectNode) < 2 || nameEntryCount(subjectNode) !== nameEntryCount(issuerNode) + 1 || last.length !== 1) return false;
  const shortened = parseDer(der.sequence(...sets.slice(0, -1).map(({ raw }) => raw)));
  return oidValue(children(last[0])[0]) === COMMON_NAME && bytesToHex(canonicalNameBytes(shortened)) === issuer;
}
