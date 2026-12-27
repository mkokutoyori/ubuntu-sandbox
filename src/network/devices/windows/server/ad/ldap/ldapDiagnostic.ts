import { WIN32_MESSAGES } from '../../../Win32Messages';
import { ldapResult, type LdapResult } from './LdapMessage';

export const ERROR_DS_OBJ_STRING_NAME_EXISTS = 8305;
export const ERROR_DS_ATT_IS_NOT_ON_OBJ = 8310;
export const ERROR_DS_ILLEGAL_MOD_OPERATION = 8311;
export const ERROR_DS_NO_PARENT_OBJECT = 8329;
export const ERROR_DS_CHILDREN_EXIST = 8332;
export const ERROR_DS_OBJ_NOT_FOUND = 8333;
export const ERROR_DS_CANT_DELETE = 8398;
export const ERROR_DS_NO_RIDS_ALLOCATED = 8208;
export const ERROR_DS_COULDNT_CONTACT_FSMO = 8367;
export const ERROR_DS_INSUFF_ACCESS_RIGHTS = 8344;
export const ERROR_DS_ATTRIBUTE_OWNED_BY_SAM = 8346;
export const ERROR_DS_MACHINE_ACCOUNT_QUOTA_EXCEEDED = 8557;
export const ERROR_INVALID_PARAMETER_CODE = 87;
export const ERROR_INVALID_PASSWORD = 86;
export const ERROR_NOT_SUPPORTED = 50;
export const ERROR_INVALID_OWNER = 1307;
export const ERROR_INVALID_SECURITY_DESCR = 1338;

export const RID_NOT_ALLOCATED = WIN32_MESSAGES.get(ERROR_DS_NO_RIDS_ALLOCATED)!;

export const ROLE_HOLDER_UNREACHABLE = WIN32_MESSAGES.get(ERROR_DS_COULDNT_CONTACT_FSMO)!;

export function win32LdapResult(resultCode: number, win32: number): LdapResult {
  const code = win32.toString(16).toUpperCase().padStart(8, '0');
  return ldapResult(resultCode, '', `${code}: ${WIN32_MESSAGES.get(win32) ?? ''}`);
}

export function ldapFailureText(result: LdapResult, fallback: string): string {
  const code = /^([0-9A-Fa-f]{8}): /.exec(result.diagnosticMessage)?.[1];
  const known = code === undefined ? undefined : WIN32_MESSAGES.get(parseInt(code, 16));
  return known ?? (result.diagnosticMessage || fallback);
}
