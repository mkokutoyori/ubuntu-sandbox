import type { WindowsPC } from '@/network/devices/WindowsPC';
import type { IShell } from '@/shell/IShell';
import { RdpDesktopShell } from '@/shell/adapters/RdpDesktopShell';
import { RDP_PORT } from '@/network/devices/windows/server/rdp/RdpSession';
import type { WindowsLogonFailureCause } from '@/network/devices/windows/events';

export const MSTSC_COMMAND = /^mstsc(?:\.exe)?(?:\s+(.*))?$/i;

export type CredentialPrompt = (prompt: string, secret: boolean) => Promise<string | null>;

export interface RemoteDesktopLaunch {
  readonly output: readonly string[];
  readonly childShell?: IShell;
}

const CREDENTIAL_TITLE = 'Windows Security\nEnter your credentials';

const CANNOT_CONNECT: readonly string[] = [
  "Remote Desktop can't connect to the remote computer for one of these reasons:",
  '',
  '1) Remote access to the server is not enabled',
  '2) The remote computer is turned off',
  '3) The remote computer is not available on the network',
  '',
  'Make sure the remote computer is turned on and connected to the network, and that remote access is enabled.',
];

function logonFailure(failure: WindowsLogonFailureCause | undefined): readonly string[] {
  if (failure === 'logon-type') {
    return ['Remote Desktop Connection', 'The connection was denied because the user account is not authorized for remote login.'];
  }
  if (failure === 'locked') {
    return [
      'Remote Desktop Connection',
      'As a security precaution, the user account has been locked because there were too many logon attempts or password change attempts. '
        + 'Wait a while before trying again, or contact your system administrator or technical support.',
    ];
  }
  return ['Windows Security', 'Your credentials did not work', 'The logon attempt failed'];
}

export function typedLinePrompt(device: WindowsPC, shown: string[]): CredentialPrompt {
  return async (prompt, secret) => {
    const typed = await device.readTypedLine(prompt);
    if (typed !== null) shown.push(...(secret ? prompt : `${prompt}${typed}`).split('\n'));
    return typed;
  };
}

export async function launchRemoteDesktop(device: WindowsPC, argsStr: string, ask: CredentialPrompt): Promise<RemoteDesktopLaunch> {
  const server = /(?:^|\s)\/v:(\S+)/i.exec(argsStr)?.[1];
  if (server === undefined) return { output: [] };
  const withPort = /^(.+):(\d{1,5})$/.exec(server);
  const computerName = withPort?.[1] ?? server;
  const port = withPort === null ? RDP_PORT : Number(withPort[2]);
  const userName = await ask(`${CREDENTIAL_TITLE}\nUser name: `, false);
  if (userName === null) return { output: [] };
  const password = await ask('Password: ', true);
  if (password === null) return { output: [] };
  const connection = device.openRdpDesktop(computerName, port, userName, password);
  if (connection === null) return { output: CANNOT_CONNECT };
  if ('stage' in connection) return { output: connection.stage === 'credssp' || connection.stage === 'session' ? logonFailure(connection.failure) : CANNOT_CONNECT };
  let opening;
  try {
    opening = await connection.desktop.open();
  } catch {
    return { output: CANNOT_CONNECT };
  }
  const childShell = new RdpDesktopShell({ device, user: userName, computerName, desktop: connection.desktop });
  return { output: opening.output === '' ? [] : opening.output.split('\n'), childShell };
}
