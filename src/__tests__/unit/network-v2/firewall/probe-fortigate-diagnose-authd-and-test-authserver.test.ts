/*
 * Probe: `diagnose debug authd fsso ...` and `diagnose test authserver ...` read on a real FortiOS 7.6.2 (vrnetlab image); the simulator
 * answered `command parse error before 'authd'` / `'authserver'`. Real answers kept: `authd fsso list` prints the three-line logon
 * frame (`----FSSO logons----`, `Total number of logons listed: 0, filtered: 0`, `----end of FSSO logons----`), `server-status` and
 * `summary` are silent, an unknown word is a parse error before it; `test authserver bogus` is a parse error before `bogus`, `radius`
 * with an unknown server answers `'<name>' is not a valid radius server name`, `local` with too few arguments prints its usage line.
 * The exchange with an existing RADIUS server (`authenticate '<user>' against '<method>' failed, assigned_rad_session_id=...`) is NOT
 * built: it answers the explicit "not built" refusal rather than a made-up transcript.
 * Discriminated with git stash on src/network: 5 of 6 fall before the change; the witness (`diagnose test application dnsproxy` still
 * answers) passes either way.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import '../../new_firewall/fortigateBatteryHarness';

const ask = (command: string) => new FortiGate('firewall-fortinet', 'FGT', 0, 0).executeCommand(command);
const first = (text: string) => text.split('\n')[0];

describe('diagnose debug authd and diagnose test authserver', () => {
  it('witness: diagnose test application dnsproxy still answers', async () => {
    expect(first(await ask('diagnose test application dnsproxy 1'))).not.toContain("parse error before 'application'");
  });

  it('authd fsso list prints the logon frame', async () => {
    expect(await ask('diagnose debug authd fsso list')).toBe('----FSSO logons----\nTotal number of logons listed: 0, filtered: 0\n----end of FSSO logons----');
  });

  it.each(['diagnose debug authd fsso server-status', 'diagnose debug authd fsso summary'])('%s is silent', async (command) => {
    expect(await ask(command)).toBe('');
  });

  it('an unknown authd word is a parse error before it', async () => {
    expect(first(await ask('diagnose debug authd bogus'))).toBe("command parse error before 'bogus'");
  });

  it('test authserver: unknown type, unknown RADIUS server and local usage', async () => {
    expect(first(await ask('diagnose test authserver bogus'))).toBe("command parse error before 'bogus'");
    expect(await ask('diagnose test authserver radius nope pap u1 abc')).toBe("'nope' is not a valid radius server name");
    expect(await ask('diagnose test authserver local u1 abc')).toBe('<group_name> <username> <password> [more_group_names]...');
  });
});
