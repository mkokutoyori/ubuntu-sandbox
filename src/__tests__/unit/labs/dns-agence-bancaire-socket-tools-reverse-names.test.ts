/*
 * Lab "DNS - Agence bancaire", the Linux workstation: netstat, ss -r and nc -v name an address with getnameinfo, which waits for the resolver (net-tools lib/inet.c INET_rresolve, iproute2 lib/utils.c
 * resolve_address, OpenBSD netcat report_sock). They asked a resolver that could not wait, so the first table and the first line of nc showed the bare address and the next, the PTR having reached the
 * cache meanwhile, the name.
 *
 * Measured on the parent commit (8 tests): 5 fall, the ones whose title says "the first" or "nc -v names". The 3 that pass either way are the WITNESS, the
 * `-n` case of netstat and ss, and the one of nc: a numeric table never asks (no PTR frame on the wire).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { bench, resetWorld, type Bench } from './_dnsLabBench';

beforeEach(resetWorld);

const ASK = 'PC-CONSEILLER';
const NAME = 'web.banquehorizon.com';

async function typed(lab: Bench, ...lines: string[]): Promise<string> {
  let output = '';
  for (const line of lines) output = (await lab.asked(ASK, 'sh', line)).output;
  return output;
}

describe('Lab DNS - agence bancaire : netstat, ss and nc wait for the reverse name', () => {
  it('WITNESS: the address has a reverse name and the connection is in the table', async () => {
    const lab = await bench();
    expect(await typed(lab, 'nc 203.0.113.20 80 &', 'netstat -tn')).toMatch(/203\.0\.113\.20:80 +ESTABLISHED/);
    expect(await typed(lab, 'getent hosts 203.0.113.20')).toContain(NAME);
  });

  it('the first netstat -t names the peer', async () => {
    expect(await typed(await bench(), 'nc 203.0.113.20 80 &', 'netstat -t')).toMatch(/ web\.banquehorizon\.:http +ESTABLISHED/);
  });

  it('the first netstat -tW prints the whole name', async () => {
    expect(await typed(await bench(), 'nc 203.0.113.20 80 &', 'netstat -tW')).toContain(` ${NAME}:http `);
  });

  it('the first ss -tr names the peer', async () => {
    expect(await typed(await bench(), 'nc 203.0.113.20 80 &', 'ss -tr')).toContain(` ${NAME}:http `);
  });

  it('netstat -n and ss without -r ask nothing', async () => {
    const lab = await bench();
    await lab.asked(ASK, 'sh', 'nc 203.0.113.20 80 &');
    for (const line of ['netstat -tn', 'ss -t', 'ss -tn']) {
      const { output, sent } = await lab.asked(ASK, 'sh', line);
      expect(output).toContain('203.0.113.20:');
      expect(sent[ASK]).toBe(0);
    }
  });

  it('nc -v names the address it listens on', async () => {
    expect(await typed(await bench(), 'sudo ip addr add 203.0.113.20/32 dev lo', 'nc -v -l 203.0.113.20 9000 > /tmp/out 2> /tmp/err &', 'cat /tmp/err')).toBe(`Listening on ${NAME} 9000`);
  });

  it('nc -v names the first peer, and writes that line before what the peer sent', async () => {
    const lab = await bench();
    const both = await typed(lab, 'sudo ip addr add 203.0.113.20/32 dev lo', 'nc -v -l 9000 > /tmp/both 2>&1 &', 'echo hello | nc -N 203.0.113.20 9000', 'cat /tmp/both');
    expect(both).toMatch(/^Listening on 0\.0\.0\.0 9000\nConnection received on web\.banquehorizon\.com \d+\nhello(\n|$)/);
  });

  it('nc -n -v shows the address and asks nothing', async () => {
    const lab = await bench();
    await typed(lab, 'sudo ip addr add 203.0.113.20/32 dev lo', 'nc -n -v -l 9000 > /tmp/both 2>&1 &');
    const { sent } = await lab.asked(ASK, 'sh', 'echo hello | nc -n -N 203.0.113.20 9000');
    expect(sent[ASK]).toBe(0);
    expect(await typed(lab, 'cat /tmp/both')).toMatch(/Connection received on 203\.0\.113\.20 \d+\nhello(\n|$)/);
  });
});
