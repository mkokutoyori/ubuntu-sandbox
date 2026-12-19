import type { TokenLogon } from './AccessToken';

export const UAC_POLICY_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System';

export interface UacSettings {
  readonly enableLua: boolean;
  readonly filterAdministratorToken: boolean;
  readonly localAccountTokenFilterPolicy: boolean;
}

export interface UacAccount {
  readonly administratorsMember: boolean;
  readonly builtinAdministrator: boolean;
}

function flagOf(values: Readonly<Record<string, unknown>> | null | undefined, name: string, fallback: boolean): boolean {
  if (!values) return fallback;
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(values)) {
    if (key.toLowerCase() !== wanted) continue;
    const number = Number(value);
    return Number.isFinite(number) ? number !== 0 : fallback;
  }
  return fallback;
}

export function uacSettingsFrom(values: Readonly<Record<string, unknown>> | null | undefined): UacSettings {
  return {
    enableLua: flagOf(values, 'EnableLUA', true),
    filterAdministratorToken: flagOf(values, 'FilterAdministratorToken', false),
    localAccountTokenFilterPolicy: flagOf(values, 'LocalAccountTokenFilterPolicy', false),
  };
}

export function tokenIsFiltered(settings: UacSettings, account: UacAccount, logon: TokenLogon, elevatedOnRequest: boolean): boolean {
  if (!account.administratorsMember || !settings.enableLua) return false;
  if (account.builtinAdministrator) return settings.filterAdministratorToken;
  if (logon === 'network') return !settings.localAccountTokenFilterPolicy;
  return !elevatedOnRequest;
}
