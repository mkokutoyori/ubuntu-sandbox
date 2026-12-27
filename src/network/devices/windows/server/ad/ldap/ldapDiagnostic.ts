import { WIN32_MESSAGES } from '../../../Win32Messages';
import { ldapResult, type LdapResult } from './LdapMessage';

export const ERROR_DS_INSUFF_ACCESS_RIGHTS = 8344;
export const ERROR_DS_ATTRIBUTE_OWNED_BY_SAM = 8346;
export const ERROR_DS_MACHINE_ACCOUNT_QUOTA_EXCEEDED = 8557;
export const ERROR_INVALID_PARAMETER_CODE = 87;
export const ERROR_INVALID_PASSWORD = 86;
export const ERROR_NOT_SUPPORTED = 50;
export const ERROR_INVALID_SECURITY_DESCR = 1338;

export function win32LdapResult(resultCode: number, win32: number): LdapResult {
  const code = win32.toString(16).toUpperCase().padStart(8, '0');
  return ldapResult(resultCode, '', `${code}: ${WIN32_MESSAGES.get(win32) ?? ''}`);
}

export function ldapFailureText(result: LdapResult, fallback: string): string {
  const code = /^([0-9A-Fa-f]{8}): /.exec(result.diagnosticMessage)?.[1];
  const known = code === undefined ? undefined : WIN32_MESSAGES.get(parseInt(code, 16));
  return known ?? (result.diagnosticMessage || fallback);
}
