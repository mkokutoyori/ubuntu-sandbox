/*
 * Probe: `config user password-policy` (captured on a real FortiOS 7.6.2 build3462: minimum-length, min-lower-case-letter, min-upper-case-letter,
 * min-non-alphanumeric, min-number, min-change-characters, expire-status with expire-days / warn-days / expired-password-renewal, reuse-password
 * with reuse-password-limit) and the `passwd-policy` of `config user local`, which is evaluated: a password that breaks the named policy is
 * refused at `set passwd`. The complexity check is the one the administrator password already used (identity of `passwordPolicy.ts`), now shared.
 * Before the change 5 of the 7 cases fell (git stash); 'a conforming password is accepted' (nothing was checked) and the witness (a user with
 * no policy takes any password) pass either way, structurally.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';

function run(sh: FortiShell, ...lines: string[]): string {
  let last = '';
  for (const line of lines) last = sh.execute(line);
  return last;
}

function lab(): FortiShell {
  const sh = new FortiShell(new FortiGate('firewall-fortinet', 'FGT', 0, 0));
  run(sh, 'config user password-policy', 'edit "strict"', 'set minimum-length 12', 'set min-upper-case-letter 2', 'set min-number 1', 'next', 'end');
  return sh;
}

describe('user password-policy', () => {
  it('stores its attributes and renders the non-default ones', () => {
    const shown = run(lab(), 'show user password-policy');
    expect(shown).toContain('set minimum-length 12');
    expect(shown).toContain('set min-upper-case-letter 2');
  });

  it('expiry attributes exist only while expiry is enabled', () => {
    const sh = lab();
    run(sh, 'config user password-policy', 'edit "strict"');
    expect(run(sh, 'set expire-days 30')).toContain("command parse error before 'expire-days'");
    run(sh, 'set expire-status enable');
    expect(run(sh, 'set expire-days 30')).toBe('');
  });

  it('a too short password is refused by the named policy', () => {
    const sh = lab();
    run(sh, 'config user local', 'edit "u"', 'set passwd-policy "strict"');
    expect(run(sh, 'set passwd "Abc1"')).toContain('at least 12 characters');
  });

  it('a password without enough capitals is refused', () => {
    const sh = lab();
    run(sh, 'config user local', 'edit "u"', 'set passwd-policy "strict"');
    expect(run(sh, 'set passwd "abcdefghijk1"')).toContain('2 uppercase letters');
  });

  it('a conforming password is accepted', () => {
    const sh = lab();
    run(sh, 'config user local', 'edit "u"', 'set passwd-policy "strict"');
    expect(run(sh, 'set passwd "ABcdefghijk1"')).toBe('');
  });

  it('an unknown policy is refused at `set passwd-policy`', () => {
    const sh = lab();
    run(sh, 'config user local', 'edit "u"');
    expect(run(sh, 'set passwd-policy "nope"')).toContain('entry not found in datasource');
  });

  it('witness: a user with no policy takes any password', () => {
    const sh = lab();
    run(sh, 'config user local', 'edit "w"');
    expect(run(sh, 'set passwd "a"')).toBe('');
  });
});
