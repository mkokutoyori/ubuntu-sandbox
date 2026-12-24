/*
 * A firewall log of a few tens of thousands of lines went into the exported topology as it stood: a lab of a few kilobytes
 * weighed 28 MB. Files of 64 KB and more are now deflated (src/network/rsyslog/Zlib.ts, the zlib of the repository) when the
 * result is shorter and inflates to the same text.
 * Before the change 2 of the 4 cases fail; the short file and the text that gains nothing pass either way (non-regression).
 */
import { describe, it, expect } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { WindowsPC } from '@/network/devices/WindowsPC';
import { exportTopology, importTopology } from '@/store/topologySerializer';

const LOG = Array.from({ length: 5_000 }, (_, n) => `2026-12-22 18:46:39 DROP TCP 203.0.113.66 192.168.20.10 ${30_000 + n} 445 - \u00e9`).join('\r\n');
const WINDOWS_LOG = 'C:\\Windows\\System32\\LogFiles\\Firewall\\pfirewall.log';

function windowsWith(content: string) {
  const server = new WindowsServer('SRV');
  server.getFileSystem().mkdirp('C:\\Windows\\System32\\LogFiles\\Firewall');
  server.getFileSystem().createFile(WINDOWS_LOG, content);
  return exportTopology('lab', new Map([[server.getId(), server]]), []);
}

const reopened = async (topology: ReturnType<typeof exportTopology>): Promise<string | undefined> => {
  const device = [...(await importTopology(JSON.parse(JSON.stringify(topology)))).deviceInstances.values()][0] as WindowsPC;
  return device.getFileSystem().readFile(WINDOWS_LOG).content;
};

describe('a large log in an exported topology', () => {
  it('is deflated on Windows and comes back letter for letter', async () => {
    const topology = windowsWith(LOG);
    expect(JSON.stringify(topology).length).toBeLessThan(LOG.length / 4);
    expect(await reopened(topology)).toBe(LOG);
  });

  it('is deflated on Linux and comes back letter for letter', async () => {
    const server = new LinuxServer('linux-server', 'SRV', 0, 0);
    server.writeFileFromEditor('/root/big.log', LOG);
    const topology = exportTopology('lab', new Map([[server.getId(), server]]), []);
    expect(JSON.stringify(topology).length).toBeLessThan(LOG.length / 4);
    const back = [...(await importTopology(JSON.parse(JSON.stringify(topology)))).deviceInstances.values()][0] as LinuxServer;
    expect(back.readFileForEditor('/root/big.log')).toBe(LOG);
  });

  it('a short file stays readable in the topology', async () => {
    const topology = windowsWith('short line');
    expect(JSON.stringify(topology)).toContain('short line');
    expect(await reopened(topology)).toBe('short line');
  });

  it('a text that gains nothing is left as it is', async () => {
    let seed = 7;
    const noise = Array.from({ length: 70_000 }, () => { seed = (seed * 48_271) % 2_147_483_647; return String.fromCharCode(33 + (seed % 90)); }).join('');
    expect(await reopened(windowsWith(noise))).toBe(noise);
  });
});
