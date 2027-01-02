/**
 * A member kept the address of the controller it had joined through: with that one off, `nltest /dsgetdc` answered 1722, a
 * logon was refused as a bad password and `gpupdate` failed, although a second controller was serving the domain.
 *
 * Discriminated against 0b6a0a271: 4 cases of 7 fall. Pass either way: the WITNESS (both controllers on), "no controller
 * left" (non-regression of the refusal) and "the surviving controller keeps creating accounts" (non-regression: the
 * directory itself already survived).
 */
import { describe, it, expect } from 'vitest';
import { joinMember, newUser, twoDomainControllers, type TwoControllers } from '@/__tests__/support/twoDomainControllers';

const MARIE = 'Trois-cafes-sans-sucre!1';

async function memberWithoutFirstController(): Promise<TwoControllers> {
  const lab = await twoDomainControllers();
  await lab.onDc1(newUser('marie', MARIE));
  expect(await joinMember(lab)).toBe('');
  expect(await lab.onMember('nltest /dsgetdc:arpege.lan')).toContain('DC: \\\\DC1.arpege.lan');
  lab.dc1.powerOff();
  return lab;
}

describe('a member finds the other controller when its own is off', () => {
  it('WITNESS: with both controllers on, marie logs on and a wrong password is refused', async () => {
    const lab = await twoDomainControllers();
    await lab.onDc1(newUser('marie', MARIE));
    await joinMember(lab);
    expect(lab.member.openRunasWindow('ARPEGE\\marie', MARIE)).not.toHaveProperty('failure');
    expect(lab.member.openRunasWindow('ARPEGE\\marie', 'pas-le-bon')).toEqual({ failure: 'bad-password' });
  });

  it('nltest names the second controller', async () => {
    const lab = await memberWithoutFirstController();
    const out = await lab.onMember('nltest /dsgetdc:arpege.lan');
    expect(out).toContain('DC: \\\\DC2.arpege.lan');
    expect(out).toContain('Address: \\\\192.168.10.11');
    expect(await lab.onMember('nltest /sc_query:arpege.lan')).toContain('Trusted DC Name \\\\DC2.arpege.lan');
  });

  it('a domain user still logs on, and a wrong password is still refused', async () => {
    const lab = await memberWithoutFirstController();
    expect(lab.member.openRunasWindow('ARPEGE\\marie', MARIE)).not.toHaveProperty('failure');
    expect(lab.member.openRunasWindow('ARPEGE\\marie', 'pas-le-bon')).toEqual({ failure: 'bad-password' });
  });

  it('the secure channel and the group policy go through the second controller', async () => {
    const lab = await memberWithoutFirstController();
    expect(await lab.onMember('Test-ComputerSecureChannel')).toBe('True');
    expect(await lab.onMember('gpupdate /force')).toContain('Computer Policy update has completed successfully.');
  });

  it('a machine joins the domain through the second controller', async () => {
    const lab = await twoDomainControllers();
    lab.dc1.powerOff();
    expect(await joinMember(lab)).toBe('');
    expect(await lab.onDc2('(Get-ADComputer POSTE1).Name')).toBe('POSTE1');
  });

  it('with no controller left the logon fails for want of one', async () => {
    const lab = await memberWithoutFirstController();
    lab.dc2.powerOff();
    expect(await lab.onMember('nltest /dsgetdc:arpege.lan')).toContain('Status = 1722');
    expect(lab.member.openRunasWindow('ARPEGE\\marie', MARIE)).toHaveProperty('failure');
  });

  it('the surviving controller keeps creating accounts, and the other learns them when it returns', async () => {
    const lab = await memberWithoutFirstController();
    await lab.onDc2(newUser('paul', MARIE));
    lab.dc1.powerOn();
    await lab.onDc1('repadmin /syncall');
    expect(await lab.onDc1('(Get-ADUser paul).Name')).toBe('paul');
    expect(await lab.onDc2('repadmin /syncall')).toContain('SyncAll terminated with no errors.');
  });
});
