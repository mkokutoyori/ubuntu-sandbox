import type { IPAddress } from '@/network/core/types';
import type { PkiTrustpoint } from '../security/CiscoSecurityConfig';

export interface RouterIdentityHost {
  fqdn(): string;
  serialNumber(): string;
  interfaceAddress(name: string): IPAddress | null;
}

export interface EnrollmentAnswers {
  readonly serialNumber?: boolean;
  readonly address?: IPAddress;
  readonly password?: string;
}

export interface RequestContent {
  readonly subject: string;
  readonly alternativeNames?: readonly string[];
  readonly attributes?: readonly { readonly type: string; readonly value: string }[];
}

export function requestedFqdn(host: RouterIdentityHost, trustpoint: PkiTrustpoint): string | null {
  if (trustpoint.fqdn === 'none') return null;
  return trustpoint.fqdn ?? host.fqdn();
}

export function configuredAddress(host: RouterIdentityHost, trustpoint: PkiTrustpoint): IPAddress | null {
  const configured = trustpoint.ipAddress;
  if (configured === undefined || configured === 'none') return null;
  return typeof configured === 'string' ? host.interfaceAddress(configured) : configured;
}

export function subjectAnnouncements(host: RouterIdentityHost, trustpoint: PkiTrustpoint): string[] {
  return [trustpoint.subjectName, requestedFqdn(host, trustpoint)]
    .filter((name): name is string => typeof name === 'string')
    .map((name) => `% The subject name in the certificate will include: ${name}`);
}

export const serialAnnouncement = (host: RouterIdentityHost): string => `% The serial number in the certificate will be: ${host.serialNumber()}`;

export function requestContent(host: RouterIdentityHost, trustpoint: PkiTrustpoint, answers: EnrollmentAnswers): RequestContent {
  const withSerial = trustpoint.serialNumber === undefined ? answers.serialNumber === true : trustpoint.serialNumber !== 'none';
  const address = trustpoint.ipAddress === undefined ? answers.address ?? null : configuredAddress(host, trustpoint);
  const fqdn = requestedFqdn(host, trustpoint);
  const device = [
    ...(withSerial ? [`serialNumber=${host.serialNumber()}`] : []),
    ...(address ? [`unstructuredAddress=${address}`] : []),
    ...(fqdn === null ? [] : [`unstructuredName=${fqdn}`]),
  ].join('+');
  const password = trustpoint.password ?? answers.password;
  return {
    subject: [trustpoint.subjectName, device].filter(Boolean).join(','),
    ...(trustpoint.fqdn !== undefined && fqdn !== null ? { alternativeNames: [fqdn] } : {}),
    ...(password ? { attributes: [{ type: 'challengePassword', value: password }] } : {}),
  };
}
