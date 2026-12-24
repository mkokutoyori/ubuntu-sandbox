import type { TokenLogon } from './AccessToken';

export const UAC_POLICY_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System';

export interface UacSettings {
  readonly enableLua: boolean;
  readonly filterAdministratorToken: boolean;
  readonly localAccountTokenFilterPolicy: boolean;
  readonly consentPromptBehaviorAdmin: number;
  readonly consentPromptBehaviorUser: number;
}

export interface UacAccount {
  readonly administratorsMember: boolean;
  readonly builtinAdministrator: boolean;
}

function numberOf(values: Readonly<Record<string, unknown>> | null | undefined, name: string, fallback: number): number {
  if (!values) return fallback;
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(values)) {
    if (key.toLowerCase() !== wanted) continue;
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }
  return fallback;
}

function flagOf(values: Readonly<Record<string, unknown>> | null | undefined, name: string, fallback: boolean): boolean {
  return numberOf(values, name, fallback ? 1 : 0) !== 0;
}

export function uacSettingsFrom(values: Readonly<Record<string, unknown>> | null | undefined): UacSettings {
  return {
    enableLua: flagOf(values, 'EnableLUA', true),
    filterAdministratorToken: flagOf(values, 'FilterAdministratorToken', false),
    localAccountTokenFilterPolicy: flagOf(values, 'LocalAccountTokenFilterPolicy', false),
    consentPromptBehaviorAdmin: numberOf(values, 'ConsentPromptBehaviorAdmin', 5),
    consentPromptBehaviorUser: numberOf(values, 'ConsentPromptBehaviorUser', 3),
  };
}

export function tokenIsFiltered(settings: UacSettings, account: UacAccount, logon: TokenLogon, elevatedOnRequest: boolean): boolean {
  if (!account.administratorsMember || !settings.enableLua) return false;
  if (account.builtinAdministrator && !settings.filterAdministratorToken) return false;
  if (logon === 'network') return !settings.localAccountTokenFilterPolicy;
  return !elevatedOnRequest;
}
