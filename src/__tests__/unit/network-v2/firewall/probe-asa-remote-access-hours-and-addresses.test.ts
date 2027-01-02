/*
 * What decides that a remote access client of an ASA enters, and where its address comes from: `vpn-access-hours` (group policy and user) read on the
 * clock of the ASA, `vpn-addr-assign aaa|local` and `reuse-delay`. The client is strongSwan in IKEv1, over the wire.
 * Authority: ASA command reference (vpn-access-hours, vpn-addr-assign, time-range, show ip local pool).
 * On the previous sources 5 of the 6 cases fall; the witness (no time range, late in the evening) passes either way.
 */
import { describe, expect, it } from 'vitest';
import { type } from '../../../support/asaCertificateLab';
import { dialling, GROUP_KEY, PASSWORD, remoteAccessLab, USER, XAUTH_CONN, type RemoteAccessLab } from '../../../support/asaRemoteAccessLab';

const REFUSED = /ERROR: %/;
const SECRETS = [`: PSK "${GROUP_KEY}"`, `${USER} : XAUTH "${PASSWORD}"`];
const OFFICE = ['time-range BUREAU', 'periodic daily 8:00 to 18:00', 'exit'];

const addresses = ({ asa }: RemoteAccessLab): (string | undefined)[] => asa.fw.vpnSessions().all().map(({ client }) => client?.address);
const heldIn = ({ asa }: RemoteAccessLab): string[] => asa.run('show ip local pool NOMADES').split('\n')[1].trim().split(/\s+/).slice(3);

async function connected(settings: readonly string[], before: readonly string[] = []) {
  const lab = await remoteAccessLab(...settings);
  if (before.length > 0) expect(await type(lab.asa.fw, 'end', ...before)).toBe('');
  const pc = await lab.laptop('203.0.113.50');
  return { ...lab, pc, said: await dialling(pc, XAUTH_CONN(), SECRETS) };
}

describe('hours of access', () => {
  it('witness: without a time range the client enters at any hour', async () => {
    expect(addresses(await connected([], ['clock set 23:00:00 1 July 2026']))).toEqual(['192.168.200.10']);
  });

  it('lets the group in during the hours, and refuses it outside them', async () => {
    const policy = [...OFFICE, 'group-policy GP-NOMADES attributes', 'vpn-access-hours value BUREAU', 'exit'];
    expect(addresses(await connected(policy, ['clock set 10:00:00 1 July 2026']))).toEqual(['192.168.200.10']);
    const late = await connected(policy, ['clock set 23:00:00 1 July 2026']);
    expect([addresses(late), late.said.includes('established successfully')]).toEqual([[], false]);
  });

  it('lets the user escape the hours of the group with none', async () => {
    const lab = await connected([...OFFICE, 'group-policy GP-NOMADES attributes', 'vpn-access-hours value BUREAU', 'exit', `username ${USER} attributes`, 'vpn-access-hours none', 'exit'], ['clock set 23:00:00 1 July 2026']);
    expect(addresses(lab)).toEqual(['192.168.200.10']);
  });
});

describe('source of the addresses', () => {
  const FRAMED = [`username ${USER} attributes`, 'vpn-framed-ip-address 192.168.77.7 255.255.255.0', 'exit'];

  it('takes the address of the user or of the pool according to vpn-addr-assign', async () => {
    expect(addresses(await connected(FRAMED))).toEqual(['192.168.77.7']);
    expect(addresses(await connected([...FRAMED, 'no vpn-addr-assign aaa']))).toEqual(['192.168.200.10']);
    expect(addresses(await connected(['no vpn-addr-assign local']))).toEqual([]);
    expect(addresses(await connected([...FRAMED, 'no vpn-addr-assign']))).toEqual([]);
  });

  it('keeps a released address aside during the reuse delay', async () => {
    const lab = await connected(['vpn-addr-assign local reuse-delay 5']);
    await type(lab.pc, 'sudo ipsec down siege');
    expect(heldIn(lab)).toEqual(['40', '1', '0']);
    await type(lab.pc, 'sudo ipsec up siege');
    expect([addresses(lab), heldIn(lab)]).toEqual([['192.168.200.11'], ['39', '1', '1']]);
    const prompt = await connected([]);
    await type(prompt.pc, 'sudo ipsec down siege', 'sudo ipsec up siege');
    expect([addresses(prompt), heldIn(prompt)]).toEqual([['192.168.200.10'], ['40', '0', '1']]);
  });

  it('is written in the running configuration, survives a reload, and refuses what does not exist', async () => {
    const { asa } = await remoteAccessLab(...OFFICE, 'group-policy GP-NOMADES attributes', 'vpn-access-hours value BUREAU', 'exit', 'vpn-addr-assign local reuse-delay 10', 'no vpn-addr-assign aaa');
    const read = async (): Promise<string[]> => (await type(asa.fw, 'show running-config')).split('\n').filter((line) => /vpn-a|BUREAU/.test(line));
    const before = await read();
    expect(before).toEqual(expect.arrayContaining(['time-range BUREAU', ' vpn-access-hours value BUREAU', 'vpn-addr-assign local reuse-delay 10', 'no vpn-addr-assign aaa']));
    for (const line of ['vpn-addr-assign dhcp', 'vpn-addr-assign local reuse-delay 481']) expect(await type(asa.fw, line), line).toMatch(REFUSED);
    await type(asa.fw, 'group-policy GP-NOMADES attributes');
    expect(await type(asa.fw, 'vpn-access-hours value ABSENT')).toMatch(REFUSED);
    await type(asa.fw, 'end', 'write memory', 'reload noconfirm', 'enable', 'configure terminal');
    expect(await read()).toEqual(before);
  });
});
