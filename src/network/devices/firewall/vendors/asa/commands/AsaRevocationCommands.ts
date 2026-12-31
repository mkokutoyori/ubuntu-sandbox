import type { AsaRevocationHost } from '@/cli/vendors/asa/asaRevocationFamily';
import { certificateMapLines, NAME_TAGS, criterionLine, type CertificateCriterion, type CertificateMap, type NameOperator } from '@/network/devices/router/pki/CertificateMap';
import { parseOcspUrl } from '@/network/http/ocsp/OcspHttpClient';
import { parseDocumentUrl } from '@/network/devices/router/pki/PkiEnrollmentClient';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { defaultCrlSettings, type AsaCrlSettings, type AsaRevocationOverride, type AsaTrustpoint, type CrlSourcePolicy } from '../pki/AsaRevocation';

export const DEFAULT_CERTIFICATE_MAP = 'DefaultCertificateMap';

const OPERATORS: readonly NameOperator[] = ['co', 'eq', 'nc', 'ne'];
const NAME_CEILING = 65;
const RULES_CEILING = 65535;
const OCSP_RULES_CEILING = 10000;
const STATIC_POINTS_CEILING = 5;
const URL_CEILING = 500;
const CACHE_CEILING = 1440;

const within = (most: number) => (word: string): number | undefined => (/^\d{1,5}$/.test(word) && Number(word) >= 1 && Number(word) <= most ? Number(word) : undefined);

function overrideWords({ map, kind, trustpoint, sequence, url }: AsaRevocationOverride): string {
  return `match certificate ${map} override ${kind}${trustpoint === undefined ? '' : ` trustpoint ${trustpoint}`} ${sequence} url ${url}`;
}

export function revocationLines({ ocspUrl, ocspNonceDisabled, overrides, acceptsSubordinates, crlSettings }: AsaTrustpoint): string[] {
  const usual = defaultCrlSettings();
  const crl = [
    ...(crlSettings.policy === usual.policy ? [] : [`policy ${crlSettings.policy}`]), ...(crlSettings.cacheMinutes === usual.cacheMinutes ? [] : [`cache-time ${crlSettings.cacheMinutes}`]),
    ...(crlSettings.enforcesNextUpdate ? [] : ['no enforcenextupdate']), ...(crlSettings.http ? [] : ['no protocol http']),
  ];
  return [
    ...(acceptsSubordinates ? [] : [' no accept-subordinates']), ...overrides.map((rule) => ` ${overrideWords(rule)}`), ...(ocspUrl === undefined ? [] : [` ocsp url ${ocspUrl}`]),
    ...(ocspNonceDisabled ? [' ocsp disable-nonce'] : []), ...(crl.length === 0 ? [] : [' crl configure', ...crl.map((line) => `  ${line}`)]),
  ];
}

export class AsaRevocationCommands implements AsaRevocationHost {
  private map?: CertificateMap;

  constructor(private readonly fw: AsaFirewall, private readonly selected: () => AsaTrustpoint, private readonly enter: (mode: string) => void) {}

  private get store() { return this.fw.pki(); }

  private settled(): string { this.fw.siteToSite().apply(); return ''; }

  acceptSubordinates(on: boolean): string { this.selected().acceptsSubordinates = on; return this.settled(); }

  ocspUrl(url: string | undefined): string {
    if (url !== undefined && (url.length >= URL_CEILING || parseOcspUrl(url) === null)) return ASA_INVALID_INPUT;
    this.selected().ocspUrl = url;
    return '';
  }

  ocspNonce(disabled: boolean): string { this.selected().ocspNonceDisabled = disabled; return ''; }

  matchCertificate(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const trustpoint = this.selected();
    const map = words.require((word) => (!present || this.store.certificateMaps.some(({ label }) => label === word) ? word : undefined));
    if (!present && words.done()) return this.withdraw(trustpoint, (rule) => rule.map === map);
    words.expect('override');
    const kind = words.require((word) => (word === 'ocsp' || word === 'cdp' ? word : undefined));
    if (!present && words.done()) return this.withdraw(trustpoint, (rule) => rule.map === map && rule.kind === kind);
    const signer = kind === 'ocsp' && words.accept('trustpoint') ? words.require((word) => (this.store.pkiTrustpoints.has(word) ? word : undefined)) : undefined;
    const sequence = words.require(within(kind === 'ocsp' ? OCSP_RULES_CEILING : STATIC_POINTS_CEILING));
    words.expect('url');
    const url = words.require((word) => ((/^[a-z]+:/i.test(word) ? parseDocumentUrl(word) : parseDocumentUrl(`http://${word}`)) === null ? undefined : word));
    words.finish();
    if (!present) return this.withdraw(trustpoint, (rule) => rule.map === map && rule.kind === kind && rule.sequence === sequence && rule.url === url);
    const replaced = (rule: AsaRevocationOverride): boolean => rule.kind === kind && rule.map === map && (kind === 'ocsp' || rule.sequence === sequence);
    trustpoint.overrides = [...trustpoint.overrides.filter((rule) => !replaced(rule)), { map, kind, trustpoint: signer, sequence, url }];
    return '';
  }

  private withdraw(trustpoint: AsaTrustpoint, doomed: (rule: AsaRevocationOverride) => boolean): string {
    const kept = trustpoint.overrides.filter((rule) => !doomed(rule));
    if (kept.length === trustpoint.overrides.length) return ASA_INVALID_INPUT;
    trustpoint.overrides = kept;
    return '';
  }

  configureCrl(present: boolean): string {
    if (present) this.enter('config-ca-crl');
    else this.selected().crlSettings = defaultCrlSettings();
    return '';
  }

  crlPolicy(policy: string): string { return this.crlSetting({ policy: policy as CrlSourcePolicy }); }

  crlCacheTime(minutes: string | undefined): string {
    const wanted = minutes === undefined ? defaultCrlSettings().cacheMinutes : within(CACHE_CEILING)(minutes);
    return wanted === undefined ? ASA_INVALID_INPUT : this.crlSetting({ cacheMinutes: wanted });
  }

  crlSetting(change: Partial<AsaCrlSettings>): string { Object.assign(this.selected().crlSettings, change); return ''; }

  certificateMap(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const label = words.after(1) === undefined && within(RULES_CEILING)(words.peek() ?? '') !== undefined ? DEFAULT_CERTIFICATE_MAP : words.require((word) => (word.length <= NAME_CEILING ? word : undefined));
    const sequence = words.require(within(RULES_CEILING));
    words.finish();
    const known = this.store.certificateMaps.find((map) => map.label === label && map.sequence === sequence);
    if (!present) {
      const others = this.store.certificateMaps.filter((map) => map !== known);
      if (known === undefined || this.references(label, sequence, others)) return ASA_INVALID_INPUT;
      this.store.certificateMaps = others;
      return this.settled();
    }
    this.map = known ?? { label, sequence, criteria: [] };
    if (known === undefined) this.store.certificateMaps = [...this.store.certificateMaps, this.map].sort((left, right) => (left.label === right.label ? left.sequence - right.sequence : 0));
    this.enter('config-ca-cert-map');
    return '';
  }

  private references(label: string, sequence: number, others: readonly CertificateMap[]): boolean {
    if (this.fw.siteToSite().configuration.groupRules.some((rule) => rule.map === label && rule.index === sequence)) return true;
    return !others.some((map) => map.label === label) && [...this.store.pkiTrustpoints.values()].some(({ overrides }) => overrides.some(({ map }) => map === label));
  }

  criterion(field: 'subject-name' | 'issuer-name', text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const attribute = words.accept('attr') ? words.require((word) => (word.toLowerCase() in NAME_TAGS ? word.toLowerCase() : undefined)) : undefined;
    const operator = words.require((word) => OPERATORS.find((each) => each === word));
    const value = words.done() ? words.take() : words.rest();
    const wanted: CertificateCriterion = { kind: 'name', field, ...(attribute === undefined ? {} : { attribute }), operator, value };
    const { criteria } = this.map!;
    const at = criteria.findIndex((known) => criterionLine(known) === criterionLine(wanted));
    if (!present && at < 0) return ASA_INVALID_INPUT;
    if (!present) criteria.splice(at, 1);
    else if (at < 0) criteria.push(wanted);
    return this.settled();
  }

  mapLines(): string[] { return certificateMapLines(this.store.certificateMaps, 'ca'); }
}
