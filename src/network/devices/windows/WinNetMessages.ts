import { systemErrorText } from './commonNetMessages';
import { NERR_MESSAGES } from './NerrMessages';
import { WIN32_MESSAGES } from './Win32Messages';

const NET_MESSAGES: ReadonlyMap<number, string> = new Map<number, string>([
  ...WIN32_MESSAGES,
  ...NERR_MESSAGES,
  [3515, 'This command can be used only on a Windows Domain Controller.'],
]);

const HELPMSG_SYNTAX = 'The syntax of this command is:\n\nNET HELPMSG\nmessage#';

export function netMessageText(code: number): string | undefined {
  return NET_MESSAGES.get(code);
}

export function systemError(code: number): string {
  return systemErrorText(code, NET_MESSAGES.get(code) ?? '');
}

export function netErrorWithHelp(code: number): string {
  return `${NET_MESSAGES.get(code) ?? ''}\n\nMore help is available by typing NET HELPMSG ${code}.`;
}

export function cmdNetHelpmsg(args: string[]): string {
  const requested = args[0];
  if (requested === undefined || !/^\d+$/.test(requested)) return HELPMSG_SYNTAX;
  const number = Number(requested);
  return NET_MESSAGES.get(number) ?? `${number} is not a valid Windows network message number.`;
}
