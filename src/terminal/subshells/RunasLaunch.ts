import type { WindowsPC } from '@/network/devices/WindowsPC';
import { parseRunasArgs, runasIncorrectPasswordMessage, runasPasswordPrompt } from '@/network/devices/windows/WinRunas';
import { logonFailureCode } from '@/network/devices/windows/server/rdp/RdpLogonScreen';
import type { RdpDesktop, RdpDesktopScreen } from '@/network/devices/windows/server/rdp/RdpMessages';
import { RdpDesktopShell, type DesktopWindow } from '@/shell/adapters/RdpDesktopShell';
import type { CredentialPrompt, RemoteDesktopLaunch } from './RemoteDesktopLaunch';

const POWERSHELL_WINDOW = /^"?(?:powershell|pwsh)(?:\.exe)?"?$/i;

export interface RunasWindowRequest {
  readonly userName: string;
  readonly program: string;
}

export function runasWindowRequest(line: string): RunasWindowRequest | null {
  const given = /^runas(?:\.exe)?\s+(.+)$/i.exec(line.trim())?.[1];
  if (given === undefined) return null;
  const parsed = parseRunasArgs(given.split(/\s+/));
  if (parsed.ok === false || parsed.invocation.netOnly || parsed.invocation.saveCred) return null;
  const { userName, command } = parsed.invocation;
  return POWERSHELL_WINDOW.test(command) ? { userName: userName.replace(/^"|"$/g, ''), program: command.replace(/^"|"$/g, '') } : null;
}

class LocalDesktopWindow implements DesktopWindow {
  private currentPrompt = '';

  constructor(private readonly desktop: RdpDesktop, private readonly onClose: () => void) {}

  get prompt(): string { return this.currentPrompt; }
  open(): Promise<RdpDesktopScreen> { return this.follow(this.desktop.open()); }
  type(line: string): Promise<RdpDesktopScreen> { return this.follow(this.desktop.type(line)); }
  answer(value: string): Promise<RdpDesktopScreen> { return this.follow(this.desktop.answer(value)); }
  close(): void { this.onClose(); }

  private async follow(answered: Promise<RdpDesktopScreen>): Promise<RdpDesktopScreen> {
    const screen = await answered;
    this.currentPrompt = screen.prompt;
    return screen;
  }
}

export async function launchRunasWindow(device: WindowsPC, request: RunasWindowRequest, ask: CredentialPrompt): Promise<RemoteDesktopLaunch> {
  const password = await ask(runasPasswordPrompt(request.userName), true);
  if (password === null) return { output: [] };
  const starting = `Attempting to start ${request.program} as user "${request.userName}" ...`;
  const opened = device.openRunasWindow(request.userName, password);
  if ('failure' in opened) {
    return { output: [starting, ...runasIncorrectPasswordMessage(request.program, logonFailureCode(opened.failure)).split('\n')] };
  }
  const desktop = new LocalDesktopWindow(opened.desktop, () => opened.close());
  const opening = await desktop.open();
  const childShell = new RdpDesktopShell({ device, user: request.userName, computerName: device.getHostname(), desktop });
  return { output: [starting, ...(opening.output === '' ? [] : opening.output.split('\n'))], childShell };
}
