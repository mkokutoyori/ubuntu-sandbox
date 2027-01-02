/**
 * `repadmin` printed a layout of its own: /showrepl had no `==== INBOUND NEIGHBORS` banner per partition nor GUIDs, its
 * /csv had invented columns, /replsummary and /syncall were two lines each, and a partner that stopped answering never
 * showed until somebody typed a command, because no scheduled pull existed.
 *
 * Layouts: Microsoft Learn cc773062 (showrepl, syncall callbacks, replicate), cc742066, cc835086, the 1722 error page,
 * techcommunity 1876015 and serverfault captures 977988, 852938, 818195, 676522 (replsummary, csv columns).
 *
 * Discriminated against 0b6a0a271: 6 cases of 7 fall. Passes either way: the WITNESS (the lab replicates).
 */
import { describe, it, expect } from 'vitest';
import { twoDomainControllers } from '@/__tests__/support/twoDomainControllers';

const GUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const STAMP = '\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}';
const CONTEXTS = [
  'DC=arpege,DC=lan', 'CN=Configuration,DC=arpege,DC=lan', 'CN=Schema,CN=Configuration,DC=arpege,DC=lan',
  'DC=DomainDnsZones,DC=arpege,DC=lan', 'DC=ForestDnsZones,DC=arpege,DC=lan',
];

describe('repadmin prints the layouts of Microsoft', () => {
  it('WITNESS: a user created on the first controller is read on the second', async () => {
    const lab = await twoDomainControllers();
    await lab.onDc1('New-ADUser marie');
    lab.clock.advance(60_000);
    expect(await lab.onDc2('(Get-ADUser marie).Name')).toBe('marie');
  });

  it('/showrepl heads the controller, then lists one neighbour per partition', async () => {
    const lab = await twoDomainControllers();
    const out = await lab.onDc2('repadmin /showrepl');
    expect(out).toMatch(new RegExp([
      '^\\nRepadmin: running command /showrepl against full DC localhost', 'Default-First-Site-Name\\\\DC2', 'DSA Options: IS_GC', 'Site Options: \\(none\\)',
      `DSA object GUID: ${GUID}`, `DSA invocationID: ${GUID}`, '', '==== INBOUND NEIGHBORS ======================================', '',
      'DC=arpege,DC=lan', '    Default-First-Site-Name\\\\DC1 via RPC', `        DSA object GUID: ${GUID}`, `        Last attempt @ ${STAMP} was successful\\.`,
    ].join('\\n')));
    expect(out.split('\n').filter((line) => /^(DC|CN)=/.test(line))).toEqual(CONTEXTS);
  });

  it('/showrepl of a silent partner gives the error, the count and the last success', async () => {
    const lab = await twoDomainControllers();
    lab.dc1.powerOff();
    lab.clock.advance(2 * 3_600_000);
    const out = await lab.onDc2('repadmin /showrepl');
    expect(out).toMatch(new RegExp(`Last attempt @ ${STAMP} failed, result 1722 \\(0x6ba\\):\\n            The RPC server is unavailable\\.\\n        [1-9]\\d* consecutive failure\\(s\\)\\.\\n        Last success @ ${STAMP}\\.`));
  });

  it('/showrepl /csv starts with the eleven columns', async () => {
    const lab = await twoDomainControllers();
    const [columns, first] = (await lab.onDc2('repadmin /showrepl /csv')).split('\n');
    expect(columns).toBe('showrepl_COLUMNS,Destination DSA Site,Destination DSA,Naming Context,Source DSA Site,Source DSA,Transport Type,Number of Failures,Last Failure Time,Last Success Time,Last Failure Status');
    expect(first).toMatch(new RegExp(`^showrepl_INFO,Default-First-Site-Name,DC2,"DC=arpege,DC=lan",Default-First-Site-Name,DC1,RPC,0,0,${STAMP},0$`));
  });

  it('/replsummary counts five links per controller, and names the one that does not answer', async () => {
    const lab = await twoDomainControllers();
    const healthy = await lab.onDc1('repadmin /replsummary');
    expect(healthy).toContain('Source DSA          largest delta    fails/total %%   error');
    expect(healthy).toContain('Destination DSA     largest delta    fails/total %%   error');
    expect(healthy.match(/^ DC[12] .* 0 \/ +5 +0 /gm)).toHaveLength(4);
    lab.dc1.powerOff();
    lab.clock.advance(2 * 3_600_000);
    const broken = await lab.onDc2('repadmin /replsummary');
    expect(broken).toMatch(/^ DC1 .* 5 \/ +5 +100 +\(1722\) The RPC server is unavailable\./m);
    expect(broken).toContain('Experienced the following operational errors trying to retrieve replication information:\n          58 - DC1.arpege.lan');
  });

  it('/syncall calls back for each partner and says how it ended', async () => {
    const lab = await twoDomainControllers();
    const out = await lab.onDc1('repadmin /syncall');
    expect(out).toMatch(new RegExp(`^CALLBACK MESSAGE: The following replication is in progress:\\n    From: ${GUID}\\._msdcs\\.arpege\\.lan\\n    To  : ${GUID}\\._msdcs\\.arpege\\.lan`));
    expect(out).toContain('CALLBACK MESSAGE: SyncAll Finished.\nSyncAll terminated with no errors.');
    const everything = await lab.onDc1('repadmin /syncall /AdeP');
    expect(everything.match(/^Syncing partition: /gm)).toHaveLength(CONTEXTS.length);
    expect(everything).toContain('To  : CN=NTDS Settings,CN=DC2,CN=Servers,CN=Default-First-Site-Name,CN=Sites,CN=Configuration,DC=arpege,DC=lan');
  });

  it('a partner is pulled on schedule, so a dead controller shows without any command', async () => {
    const lab = await twoDomainControllers();
    expect(await lab.onDc2('repadmin /failcache')).toBe('No entries in the failure cache.');
    lab.dc1.powerOff();
    lab.clock.advance(2 * 3_600_000);
    expect(await lab.onDc2('repadmin /failcache')).toContain('1722 (0x6ba)');
  });
});
