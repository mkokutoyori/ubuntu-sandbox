/*
 * Two defects met while inspecting application traffic. The lines of a multi-line SMTP reply between the first and the last went out
 * without the reply code, where RFC 5321 section 4.2.1 requires every line but the last to begin with the code and a hyphen. An HTTP
 * client whose connection was reset or closed without an answer waited for `-m`, or said `Empty reply` for a reset.
 * Authority: RFC 5321; curl 7.81.0 (tag curl-7_81_0) `lib/sendf.c` Curl_recv_plain (`Recv failure: %s`, CURLE_RECV_ERROR = 56) and
 * `lib/strerror.c` get_winsock_error (`Connection was reset`).
 * Discriminated on 12fe8f722 with this file copied: 3 of 4 fall; the round trip of the codec passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import type { TcpSocket } from '@/network/tcp/TcpStack';
import { decodeReply, encodeReply, reply } from '@/network/smtp/replies';

beforeEach(() => { resetCounters(); });

function lab<Client extends LinuxPC | WindowsPC>(client: Client, answer: (socket: TcpSocket) => void): Client {
  const server = new LinuxPC('linux-pc', 'SRV');
  client.configureInterface('eth0', new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  server.configureInterface('eth0', new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  new Cable('c').connect(client.getPort('eth0')!, server.getPort('eth0')!);
  server.getTcpStack().listen(8000, { onAccept: (socket) => { socket.onData(() => answer(socket)); } });
  return client;
}

describe('SMTP multi-line reply (RFC 5321 4.2.1)', () => {
  it('starts every line with the code', () => {
    expect(encodeReply(reply(250, 'srv', 'PIPELINING', '8BITMIME', 'STARTTLS'))).toBe('250-srv\r\n250-PIPELINING\r\n250-8BITMIME\r\n250 STARTTLS\r\n');
  });

  it('reads back what it writes', () => {
    const message = reply(214, 'Commands:', '250 is a code', '', 'end');
    expect(decodeReply(encodeReply(message))).toEqual(message);
  });
});

describe('curl on a connection that ends without an answer', () => {
  it('a reset is a receive failure, in the words of each platform', async () => {
    const linux = lab(new LinuxPC('linux-pc', 'PC'), (socket) => { socket.abort(); });
    expect(await linux.executeCommand('curl -sS -m 5 http://10.0.0.2:8000/')).toBe('curl: (56) Recv failure: Connection reset by peer');
    const windows = lab(new WindowsPC('windows-pc', 'WIN'), (socket) => { socket.abort(); });
    expect(await windows.executeCommand('curl -sS http://10.0.0.2:8000/')).toBe('curl: (56) Recv failure: Connection was reset');
  });

  it('a close is an empty reply at once, not at the end of -m', async () => {
    const linux = lab(new LinuxPC('linux-pc', 'PC'), (socket) => { socket.close(); });
    expect(await linux.executeCommand('curl -sS -m 5 http://10.0.0.2:8000/')).toBe('curl: (52) Empty reply from server');
  });
});
