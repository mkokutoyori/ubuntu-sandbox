import type { WindowsPC } from '@/network/devices/WindowsPC';
import type { CredentialPrompt } from './RemoteDesktopLaunch';

const NET_USER = /^net1?(?:\.exe)?\s+user\s+(.+)$/i;
const FIRST_PROMPT = 'Type a password for the user: ';
const SECOND_PROMPT = 'Retype the password to confirm: ';

export function asksNetUserPassword(line: string): boolean {
  const words = NET_USER.exec(line.trim())?.[1].split(/\s+/) ?? [];
  return words.filter((word) => !word.startsWith('/'))[1] === '*';
}

export async function readNetUserPassword(device: WindowsPC, ask: CredentialPrompt): Promise<boolean> {
  for (;;) {
    const password = await ask(FIRST_PROMPT, true);
    const confirmation = password === null ? null : await ask(SECOND_PROMPT, true);
    if (password === null || confirmation === null) return false;
    if (password !== confirmation) continue;
    device.offerNetUserPassword(password);
    return true;
  }
}
