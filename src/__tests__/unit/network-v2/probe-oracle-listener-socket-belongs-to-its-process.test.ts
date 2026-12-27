/*
 * The socket of port 1521 belongs to the tnslsnr that ps shows. Measured in the Windows Server book: the backup server lost its
 * port 1521 after ten simulated days, because the listener was registered under the invented pid 2001, and the first ordinary command that
 * received pid 2001 closed "its" sockets when it ended.
 * Two of the four cases fall on the previous code: the invented owner at boot, and the port lost when pid 2001 ends. Two pass either way: the
 * running listener already gave its pid (non-regression), and a killed listener must still close its port (witness).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const listenerSockets = (server: LinuxServer) => server.getSocketTable().getListening().filter((entry) => entry.protocol === 'tcp' && entry.localPort === 1521);
const listenerProcess = async (server: LinuxServer): Promise<number> => Number((await server.executeCommand('pgrep -o tnslsnr')).trim());
const newestPid = async (server: LinuxServer): Promise<number> => Number((await server.executeCommand('ps -o pid= -C ps')).trim());
const pastThePid = async (server: LinuxServer, pid: number): Promise<void> => {
  for (let round = 0; round < 15 && await newestPid(server) <= pid; round += 1) await server.executeCommand('for i in $(seq 1 200); do ps > /dev/null; done');
};

describe('the listener of Oracle and the sockets it owns', () => {
  it('gives port 1521 the listener ps shows at boot, before the database has been touched', async () => {
    const server = new LinuxServer('linux-server', 'SRV', 0, 0);
    const owners = listenerSockets(server).map((entry) => [entry.processName, entry.pid]);
    const pid = await listenerProcess(server);
    expect(owners).toEqual([['tnslsnr', pid], ['tnslsnr', pid]]);
  });

  it('keeps the port under the pid of the running listener once the database has answered', async () => {
    const server = new LinuxServer('linux-server', 'SRV', 0, 0);
    await server.executeCommand('lsnrctl status');
    const pid = await listenerProcess(server);
    expect(listenerSockets(server).map((entry) => entry.pid)).toEqual([pid, pid]);
  });

  it('keeps the port open when an ordinary command receives pid 2001 and ends', async () => {
    const server = new LinuxServer('linux-server', 'SRV', 0, 0);
    await pastThePid(server, 2001);
    expect(await newestPid(server)).toBeGreaterThan(2001);
    expect(listenerSockets(server)).toHaveLength(2);
  }, 60_000);

  it('still loses the port when the listener itself is killed', async () => {
    const server = new LinuxServer('linux-server', 'SRV', 0, 0);
    await server.executeCommand('lsnrctl status');
    await server.executeCommand(`sudo kill -9 ${await listenerProcess(server)}`);
    expect(listenerSockets(server)).toHaveLength(0);
  });
});
