/*
 * A lab saved before ufw 0.36.1 was ported holds /etc/ufw/user.rules in the simulator's own former layout: iptables rules and
 * no `### tuple ###` line. ufw reads its rules from the tuples alone, so the machine came back with an empty rule list while
 * the reader had left a closed door. The former text is translated when the lab is opened.
 * Before the change 4 of the 5 cases fail. Passing either way: a lab saved in the layout of 0.36.1 (witness: it proves that the
 * export, the edit of the JSON and the import of this file are sound).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

const FORMER_HEAD = (prefix: string): string => [
  '*filter', `:${prefix}-user-input - [0:0]`, `:${prefix}-user-output - [0:0]`, `:${prefix}-user-forward - [0:0]`,
  `:${prefix}-user-limit-accept - [0:0]`, '### default incoming: deny', '### default outgoing: allow', '', '',
].join('\n');

const FORMER_V4 = `${FORMER_HEAD('ufw')}-A ufw-user-input -p tcp --dport 22 -s 192.168.10.0/24 -j ufw-user-limit-accept
-A ufw-user-input -p tcp --dport 80 -j ACCEPT
-A ufw-user-input -p tcp --dport 53 -p udp --dport 53 -j ACCEPT
-A ufw-user-input -i eth0 -p udp --dport 514 -s 192.168.20.1 -j ACCEPT -m comment --comment 'journaux de R-TILLEULS'
-A ufw-user-logging-input -p tcp --dport 23 -m conntrack --ctstate NEW -m limit --limit 3/min --limit-burst 10 -j LOG --log-prefix "[UFW BLOCK] "
-A ufw-user-input -p tcp --dport 23 -j DROP
-A ufw-user-output -p tcp --dport 25 -d 203.0.113.9 -j REJECT
COMMIT
`;
const FORMER_V6 = `${FORMER_HEAD('ufw6')}-A ufw6-user-input -p tcp --dport 80 -j ACCEPT\nCOMMIT\n`;

async function reopened(edit: (saved: TopologyExport) => void): Promise<LinuxServer> {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  await server.executeCommand('ufw allow 8080/tcp');
  await server.executeCommand('ufw --force enable');
  const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), []))) as TopologyExport;
  edit(saved);
  const opened = await importTopology(saved);
  return [...opened.deviceInstances.values()][0] as LinuxServer;
}

const withFormerRules = (saved: TopologyExport): void => {
  for (const file of saved.devices[0].files ?? []) {
    if (file.path === '/etc/ufw/user.rules') file.content = FORMER_V4;
    if (file.path === '/etc/ufw/user6.rules') file.content = FORMER_V6;
  }
};

describe('a lab saved with the former layout of /etc/ufw/user.rules', () => {
  beforeEach(() => restoreProductionDefaults());

  it('keeps every rule in ufw status', async () => {
    const server = await reopened(withFormerRules);
    const status = (await server.executeCommand('ufw status')).split('\n').map((line) => line.trimEnd().replace(/ {2,}/g, '|'));
    expect(status.slice(status.indexOf('') + 1).filter((line) => line !== '').slice(2)).toEqual([
      '22/tcp|LIMIT|192.168.10.0/24', '80/tcp|ALLOW|Anywhere', '53|ALLOW|Anywhere',
      '514/udp on eth0|ALLOW|192.168.20.1|# journaux de R-TILLEULS', '23/tcp|DENY|Anywhere|(log)',
      '80/tcp (v6)|ALLOW|Anywhere (v6)', '203.0.113.9 25/tcp|REJECT OUT|Anywhere',
    ]);
  });

  it('holds the tuples of 0.36.1 in a file that only root reads', async () => {
    const server = await reopened(withFormerRules);
    expect(await server.executeCommand('grep -c "^### tuple ###" /etc/ufw/user.rules')).toBe('6');
    expect(await server.executeCommand('grep "^### tuple ###" /etc/ufw/user.rules | head -1')).toBe('### tuple ### limit tcp 22 0.0.0.0/0 any 192.168.10.0/24 in');
    expect(await server.executeCommand('stat -c %a /etc/ufw/user.rules')).toBe('640');
  });

  it('is loaded again by ufw reload', async () => {
    const server = await reopened(withFormerRules);
    await server.executeCommand('ufw reload');
    expect(await server.executeCommand('iptables -S ufw-user-input')).toContain('-A ufw-user-input -p tcp -m tcp --dport 80 -j ACCEPT');
  });

  it('accepts a new rule beside the former ones', async () => {
    const server = await reopened(withFormerRules);
    await server.executeCommand('ufw allow 443/tcp');
    const status = await server.executeCommand('ufw status');
    expect(status).toMatch(/^22\/tcp +LIMIT +192\.168\.10\.0\/24 *$/m);
    expect(status).toMatch(/^443\/tcp +ALLOW +Anywhere *$/m);
  });
});

describe('a lab saved with the layout of ufw 0.36.1', () => {
  it('comes back with its rules', async () => {
    const server = await reopened(() => undefined);
    expect(await server.executeCommand('ufw status')).toMatch(/^8080\/tcp +ALLOW +Anywhere *$/m);
  });
});
