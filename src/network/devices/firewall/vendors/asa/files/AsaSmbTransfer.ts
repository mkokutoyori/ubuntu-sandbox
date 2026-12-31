import { dialSmbShare } from '@/network/devices/windows/server/smb/SmbClient';
import type { TcpStack } from '@/network/tcp/TcpStack';
import type { RemoteFile } from './AsaFileUrl';
import type { FileOutcome } from './AsaScpTransfer';

const ABSENT = 'No such file or directory';
const REFUSALS: Readonly<Record<number, string>> = Object.freeze({ 5: 'Permission denied', 67: ABSENT, 1326: 'Permission denied', 1331: 'Permission denied', 1385: 'Permission denied', 1909: 'Permission denied' });
const UNREACHED = Object.freeze({ refused: 'Connection refused', timeout: 'Timed out', unreachable: 'No route to host', 'host-unreachable': 'No route to host' });
const OTHER_FAILURE = 'Undefined error';

export interface SmbServer { readonly file: RemoteFile; readonly address: string; readonly tcp: TcpStack; readonly workstation: string }

export function smbExchange({ file, address, tcp, workstation }: SmbServer, password: string | undefined, body: string | undefined): FileOutcome {
  const [shareName, ...inside] = file.path.split('/').filter(Boolean);
  if (shareName === undefined || inside.length === 0) return { failure: ABSENT };
  const { connection, connectFailure, systemErrorCode = 0 } = dialSmbShare({
    tcpStack: tcp, targetIp: address, shareName, username: file.user ?? '', password: password ?? '', workstation, ...(file.port === undefined ? {} : { port: file.port }),
  });
  if (connection === undefined) return { failure: connectFailure === undefined ? REFUSALS[systemErrorCode] ?? OTHER_FAILURE : UNREACHED[connectFailure] };
  try {
    const path = inside.join('\\');
    if (body !== undefined) {
      const { ok, error } = connection.write(path, body);
      return ok ? { content: '' } : { failure: refusalOf(error) };
    }
    const { ok, content, error } = connection.read(path);
    return ok ? { content: content ?? '' } : { failure: refusalOf(error) };
  } finally {
    connection.disconnect();
  }
}

function refusalOf(message: string | undefined): string {
  return /denied/i.test(message ?? '') ? 'Permission denied' : /cannot find|not found/i.test(message ?? '') ? ABSENT : OTHER_FAILURE;
}
