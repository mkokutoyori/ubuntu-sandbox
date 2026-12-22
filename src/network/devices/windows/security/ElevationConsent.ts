import type { UacSettings } from './UacPolicy';

export type ElevationAnswer =
  | { readonly outcome: 'granted'; readonly account: string }
  | { readonly outcome: 'cancelled' }
  | { readonly outcome: 'denied' };

export type ElevationDemand = 'none' | 'consent' | 'credentials' | 'denied';

export type ElevationPrompt = (prompt: string, secret: boolean) => Promise<string | null>;

export interface ElevationRequest {
  readonly program: string;
  readonly account: string;
  readonly demand: ElevationDemand;
}

export type AdministratorLogon = (account: string, password: string) =>
  | { readonly kind: 'administrator'; readonly account: string }
  | { readonly kind: 'standard' }
  | { readonly kind: 'rejected' };

const PUBLISHED_PROGRAMS: Readonly<Record<string, { readonly title: string; readonly publisher: string }>> = {
  'cmd.exe': { title: 'Windows Command Processor', publisher: 'Microsoft Windows' },
  'powershell.exe': { title: 'PowerShell 7', publisher: 'Microsoft Corporation' },
  'pwsh.exe': { title: 'PowerShell 7', publisher: 'Microsoft Corporation' },
};

const REJECTED = 'The user name or password is incorrect. Try again.';
const NOT_AN_ADMINISTRATOR = 'The requested operation requires elevation.';

export function elevationDemandOf(settings: UacSettings, account: { readonly administrator: boolean; readonly filtered: boolean }): ElevationDemand {
  if (!account.administrator) {
    return settings.enableLua && settings.consentPromptBehaviorUser === 0 ? 'denied' : 'credentials';
  }
  if (!account.filtered || settings.consentPromptBehaviorAdmin === 0) return 'none';
  return settings.consentPromptBehaviorAdmin === 1 || settings.consentPromptBehaviorAdmin === 3 ? 'credentials' : 'consent';
}

function elevationTitle(program: string): string {
  const known = PUBLISHED_PROGRAMS[program.toLowerCase()];
  return [
    'User Account Control',
    'Do you want to allow this app to make changes to your device?',
    '',
    known?.title ?? program,
    ...(known === undefined ? [] : [`Verified publisher: ${known.publisher}`]),
    'File origin: Hard drive on this computer',
    '',
  ].join('\n');
}

export async function askForElevation(request: ElevationRequest, ask: ElevationPrompt, logon: AdministratorLogon): Promise<ElevationAnswer> {
  if (request.demand === 'none') return { outcome: 'granted', account: request.account };
  if (request.demand === 'denied') return { outcome: 'denied' };
  const title = elevationTitle(request.program);
  if (request.demand === 'consent') {
    const answer = (await ask(`${title}\nYes / No: `, false))?.trim() ?? '';
    return /^y(es)?$/i.test(answer) ? { outcome: 'granted', account: request.account } : { outcome: 'cancelled' };
  }
  let notice = `${title}\nTo continue, enter an admin user name and password.`;
  for (;;) {
    const account = (await ask(`${notice}\nUser name: `, false))?.trim() ?? '';
    if (account === '') return { outcome: 'cancelled' };
    const password = await ask('Password: ', true);
    if (password === null) return { outcome: 'cancelled' };
    const checked = logon(account, password);
    if (checked.kind === 'administrator') return { outcome: 'granted', account: checked.account };
    notice = checked.kind === 'standard' ? NOT_AN_ADMINISTRATOR : REJECTED;
  }
}
