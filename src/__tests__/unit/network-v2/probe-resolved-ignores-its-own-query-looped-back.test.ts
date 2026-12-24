/**
 * Probe — systemd-resolved given its own stub (127.0.0.53) as the DNS server of a link.
 *
 * Authority: systemd v249, `src/resolve/resolved-dns-stub.c` (dns_stub_process_query: "Got our own packet looped back, ignoring.") and
 * `resolved-manager.c` (manager_packet_from_our_transaction). The link accepts the address, only the global list filters it
 * (`resolved-conf.c`), so the query really goes out and comes back.
 *
 * Measured on the parent commit: 2 of the 3 cases fall, on "Maximum call stack size exceeded". "witness:" passes either way: it
 * proves that the stub of this lab answers a client that asks it the ordinary way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { LinuxServer } from '@/network/devices/LinuxServer';

let machine: LinuxServer;
let clock: VirtualTimeScheduler;

beforeEach(async () => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  machine = new LinuxServer('linux-server', 'web');
  machine.powerOn();
  await run('ip addr add 10.0.0.5/24 dev eth0; echo "10.0.0.9 known.example" >> /etc/hosts');
});

async function run(command: string): Promise<string> {
  let output: string | undefined;
  let failure: unknown;
  machine.executeCommand(command).then((text) => { output = text; }, (error: unknown) => { failure = error; });
  for (let round = 0; round < 200 && output === undefined && failure === undefined; round++) {
    await new Promise((resolve) => { setImmediate(resolve); });
    clock.advance(500);
  }
  if (failure !== undefined) throw failure as Error;
  return output ?? '(no answer)';
}

describe('a link whose DNS server is the stub itself', () => {
  it('witness: the stub answers a client from /etc/hosts', async () => {
    await run('resolvectl dns eth0 127.0.0.53');
    expect(await run('dig +short @127.0.0.53 known.example')).toContain('10.0.0.9');
  });

  it('a name nobody knows fails instead of going round for ever', async () => {
    await run('resolvectl dns eth0 127.0.0.53');
    const answer = await run('resolvectl query unknown.example');
    expect(answer).toMatch(/^unknown\.example: /m);
    expect(answer).not.toContain('call stack');
  });

  it('a client of the stub is told so, and the stub still serves the next one', async () => {
    await run('resolvectl dns eth0 127.0.0.53');
    expect(await run('dig @127.0.0.53 unknown.example')).not.toContain('NOERROR');
    expect(await run('dig +short @127.0.0.53 known.example')).toContain('10.0.0.9');
  });
});
