/*
 * Reference: systemd v249 src/login/loginctl.c (the version the machine announces; an earlier port followed v255: STATE/IDLE/SINCE columns, vertical tables, --kill-whom, HandleRebootKey) (verb table with its argument counts, getopt option set "hp:P:als:H:M:n:o:", the tables built with table_new, show_table footer
 * "N sessions listed." / "No sessions.", the tab-indented status screens of print_session_status_info / print_user_status_info / print_seat_status_info with the journal of the unit, print_property and
 * bus_print_all_properties for show-*, the error prefixes of every verb), logind-dbus.c (manager_get_session_from_creds "No session '%s' known", manager_get_user_from_creds,
 * manager_get_seat_from_creds, method_set_user_linger writing /var/lib/systemd/linger/<name>), logind-session-dbus.c / logind-user-dbus.c / logind-seat-dbus.c (property lists and
 * their order), logind.c manager_reset_config (defaults of the manager properties) and time-util.c format_timestamp_relative_full.
 * Before this change loginctl was a hand-written formatter: fixed-width columns, list-sessions "0 sessions listed." for an empty table, no JSON output,
 * show-session / user-status printing the same property dump, an unknown verb answered "Unknown command verb 'x'." for everything, every option but --signal ignored, linger always "no",
 * no enable-linger / disable-linger / kill-user / lock-sessions / attach / flush-devices / terminate-seat, and no authorization: any user terminated any session.
 *
 * Measured against the commit before (git stash of src/network): see the commit message for the count; the WITNESS cases pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

let pc: LinuxPC;
let srv: LinuxServer;

beforeEach(async () => {
  EquipmentRegistry.resetInstance();
  pc = new LinuxPC('linux-pc', 'pc1', 0, 0);
  srv = new LinuxServer('linux-server', 'srv1', 0, 0);
  const sw = new CiscoSwitch('switch-cisco', 'sw', 8, 0, 0);
  [pc, srv, sw].forEach((d) => d.powerOn());
  new Cable('c1').connect(pc.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
  new Cable('c2').connect(srv.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
  await pc.executeCommand('sudo ifconfig eth0 10.0.0.1');
  await srv.executeCommand('sudo ifconfig eth0 10.0.0.2');
  await pc.executeCommand('ssh -tt alice@10.0.0.2 sleep 60', 'alice\n');
});

const run = (command: string) => srv.executeCommand(command);

async function aliceSession(): Promise<string> {
  const row = (await run('loginctl list-sessions --no-legend')).split('\n').find((line) => line.includes('alice')) ?? '';
  return row.trim().split(/\s+/)[0];
}

describe('WITNESS the lab', () => {
  it('has the ssh session of alice in list-sessions', async () => {
    expect(await run('loginctl list-sessions')).toContain('alice');
  });
});

describe('list-sessions, list-users, list-seats print the tables of systemd 249', () => {
  it('list-sessions has the five columns and the footer', async () => {
    const lines = (await run('loginctl list-sessions')).split('\n');
    expect(lines[0]).toBe('SESSION  UID USER  SEAT  TTY');
    expect(lines.at(-1)).toBe('2 sessions listed.');
    expect(lines.at(-2)).toBe('');
  });

  it('a session without seat has an empty cell, a session on seat0 shows seat0', async () => {
    const out = await run('loginctl list-sessions');
    expect(out).toMatch(/^ *\d+ +1000 alice {7}pts\/0 *$/m);
    expect(out).toMatch(/^ *\d+ +0 root +seat0 tty1 *$/m);
  });

  it('no verb is list-sessions', async () => {
    expect(await run('loginctl')).toBe(await run('loginctl list-sessions'));
  });

  it('--no-legend drops the header and the footer', async () => {
    const out = await run('loginctl list-sessions --no-legend');
    expect(out).not.toContain('SESSION');
    expect(out).not.toContain('listed');
  });

  it('-o json prints the table as a JSON array, without legend', async () => {
    const out = await run('loginctl -o json list-sessions');
    const rows = JSON.parse(out) as Array<Record<string, unknown>>;
    expect(rows.map((row) => row.user).sort()).toEqual(['alice', 'root']);
    const alice = rows.find((row) => row.user === 'alice')!;
    expect(alice).toEqual({ session: expect.any(String), uid: 1000, user: 'alice', seat: '', tty: 'pts/0' });
  });

  it('list-users has the UID and USER columns', async () => {
    const lines = (await run('loginctl list-users')).split('\n');
    expect(lines[0]).toMatch(/^ *UID USER *$/);
    expect(lines).toContain('2 users listed.');
  });

  it('list-seats lists seat0', async () => {
    expect(await run('loginctl list-seats')).toBe('SEAT\nseat0\n\n1 seats listed.');
  });
});

describe('the verbs refuse what the verb table refuses', () => {
  it.each([
    ['loginctl list-sessions x y', 'Too many arguments.'],
    ['loginctl terminate-session', 'Too few arguments.'],
    ['loginctl kill-session', 'Too few arguments.'],
    ['loginctl attach seat0', 'Too few arguments.'],
    ['loginctl flush-devices x y', 'Too many arguments.'],
    ['loginctl zorglub', "Unknown command verb 'zorglub'."],
  ])('%s', async (line, message) => {
    expect(await run(line)).toContain(message);
  });

  it('-n takes an unsigned integer', async () => {
    expect(await run('loginctl -n x list-sessions')).toBe("Failed to parse lines 'x'");
  });

  it('-o refuses an unknown output mode', async () => {
    expect(await run("loginctl -o bad list-sessions")).toBe("Unknown output 'bad'.");
  });

  it('-s refuses an unknown signal', async () => {
    expect(await run('loginctl -s NOPE kill-session 1')).toBe('Failed to parse signal string NOPE.');
  });

  it('--kill-who is leader or all', async () => {
    const id = await aliceSession();
    expect(await run(`loginctl kill-session --kill-who=everyone ${id}`)).toBe("Could not kill session: Invalid kill parameter 'everyone'");
  });
});

describe('help and version', () => {
  it('-h lists the seat verbs that were missing and --kill-who', async () => {
    const out = await run('loginctl -h');
    expect(out).toContain('  attach NAME DEVICE...    Attach one or more devices to a seat');
    expect(out).toContain('  flush-devices            Flush all device associations');
    expect(out).toContain('  terminate-seat NAME...   Terminate all sessions on one or more seats');
    expect(out).toContain('     --kill-who=WHO        Who to send signal to');
    expect(out.split('\n')[0]).toBe('loginctl [OPTIONS...] COMMAND ...');
  });

  it('--version prints the version of systemd of the machine', async () => {
    expect((await run('loginctl --version')).split('\n')[0]).toBe('systemd 249 (249.11-0ubuntu3)');
  });
});

describe('status screens are indented by a tabulation', () => {
  it('session-status prints the title, then right-aligned fields', async () => {
    const id = await aliceSession();
    const lines = (await run(`loginctl session-status ${id}`)).split('\n');
    expect(lines[0]).toBe(`${id} - alice (1000)`);
    expect(lines[1]).toMatch(/^\t {3}Since: \w{3} \d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC; .+ ago$/);
    expect(lines).toContain('\t     TTY: pts/0');
    expect(lines).toContain('\t  Remote: 10.0.0.1');
    expect(lines).toContain('\t Service: sshd; type tty; class user');
    expect(lines).toContain('\t   State: active');
    expect(lines).toContain(`\t    Unit: session-${id}.scope`);
    expect(lines.slice(lines.indexOf(`\t    Unit: session-${id}.scope`) + 1).some((line) => /^\t\t {2}[├└]─ *\d+ /.test(line))).toBe(true);
  });

  it('user-status marks the display session with a star and says Linger', async () => {
    const id = await aliceSession();
    const lines = (await run('loginctl user-status alice')).split('\n');
    expect(lines[0]).toBe('alice (1000)');
    expect(lines).toContain(`\tSessions: *${id}`);
    expect(lines).toContain('\t  Linger: no');
    expect(lines).toContain('\t    Unit: user-1000.slice');
  });

  it('seat-status lists the sessions of the seat', async () => {
    const out = await run('loginctl seat-status seat0');
    expect(out.split('\n')[0]).toBe('seat0');
    expect(out).toMatch(/^\tSessions: \*\d+$/m);
  });

  it('two sessions in a row are separated by a blank line', async () => {
    const id = await aliceSession();
    const out = await run(`loginctl session-status ${id} ${id}`);
    expect(out).toContain(`\n\n${id} - alice`);
  });
});

describe('show-* print properties in the order of the D-Bus vtable', () => {
  it('show-user prints UID, GID, Name ... Linger', async () => {
    const names = (await run('loginctl show-user alice')).split('\n').map((line) => line.split('=')[0]);
    expect(names).toEqual([
      'UID', 'GID', 'Name', 'Timestamp', 'TimestampMonotonic', 'RuntimePath', 'Service', 'Slice', 'Display', 'State', 'Sessions',
      'IdleHint', 'IdleSinceHint', 'IdleSinceHintMonotonic', 'Linger',
    ]);
  });

  it('show-session skips the empty strings and keeps the order', async () => {
    const id = await aliceSession();
    const names = (await run(`loginctl show-session ${id}`)).split('\n').map((line) => line.split('=')[0]);
    expect(names).toEqual([
      'Id', 'User', 'Name', 'Timestamp', 'TimestampMonotonic', 'VTNr', 'TTY', 'Remote', 'RemoteHost', 'Service', 'Scope', 'Leader', 'Audit', 'Type', 'Class',
      'Active', 'State', 'IdleHint', 'IdleSinceHint', 'IdleSinceHintMonotonic', 'LockedHint',
    ]);
  });

  it('-a shows the empty properties too', async () => {
    const id = await aliceSession();
    const out = await run(`loginctl show-session -a ${id}`);
    expect(out).toContain('\nSeat=\n');
    expect(out).toContain('\nDisplay=\n');
  });

  it('-p keeps the requested properties, -P and --value print the value alone', async () => {
    const id = await aliceSession();
    expect(await run(`loginctl show-session -p Type -p Class ${id}`)).toBe('Type=tty\nClass=user');
    expect(await run(`loginctl show-session -P Service ${id}`)).toBe('sshd');
    expect(await run(`loginctl show-session --value -p State ${id}`)).toBe('active');
  });

  it('-p Name=value prints the property only when it has that value', async () => {
    const id = await aliceSession();
    expect(await run(`loginctl show-session -p Type=tty ${id}`)).toBe('Type=tty');
    expect(await run(`loginctl show-session -p Type=x11 ${id}`)).toBe('');
  });

  it('without a session, show-session inspects the manager with the defaults of logind.conf', async () => {
    const out = await run('loginctl show-session');
    expect(out).toContain('NAutoVTs=6');
    expect(out).toContain('KillExcludeUsers=root');
    expect(out).toContain('InhibitDelayMaxUSec=5s');
    expect(out).toContain('UserStopDelayUSec=10s');
    expect(out).toContain('IdleActionUSec=30min');
    expect(out).toContain('SessionsMax=8192');
    expect(out).toContain('NCurrentSessions=2');
    expect(out).not.toContain('StopIdleSessionUSec');
    expect(out).not.toContain('HandleRebootKey');
  });

  it('show-seat prints CanTTY and the sessions', async () => {
    const out = await run('loginctl show-seat seat0');
    expect(out).toContain('Id=seat0');
    expect(out).toContain('CanTTY=yes');
    expect(out).toContain('CanGraphical=no');
  });
});

describe('lookup errors name the logind error', () => {
  it.each([
    ['loginctl show-session nope', "Failed to get session path: No session 'nope' known"],
    ['loginctl session-status nope', "Failed to get session path: No session 'nope' known"],
    ['loginctl show-seat seat9', "Failed to get seat: No seat 'seat9' known"],
    ['loginctl show-user nobodyx', 'Failed to look up user nobodyx: No such process'],
    ['loginctl terminate-session nope', "Failed to issue method call: No session 'nope' known"],
    ['loginctl kill-session nope', "Could not kill session: No session 'nope' known"],
    ['loginctl terminate-seat seat9', "Could not terminate seat: No seat 'seat9' known"],
  ])('%s', async (line, message) => {
    expect(await run(line)).toBe(message);
  });

  it('a user that exists but is neither logged in nor lingering is refused', async () => {
    expect(await run('loginctl show-user bob')).toBe('Failed to get user: User ID 1001 is not logged in or lingering');
  });
});

describe('linger is the file /var/lib/systemd/linger/<user>', () => {
  it('enable-linger creates the file, shows in list-users and show-user', async () => {
    expect(await run('loginctl enable-linger alice')).toBe('');
    expect(await run('ls /var/lib/systemd/linger')).toBe('alice');
    expect(await run('loginctl show-user alice -P Linger')).toBe('yes');
    expect(await run('loginctl list-users')).toMatch(/^1000 alice$/m);
  });

  it('disable-linger removes it', async () => {
    await run('loginctl enable-linger alice');
    await run('loginctl disable-linger alice');
    expect(await run('ls /var/lib/systemd/linger')).toBe('');
    expect(await run('loginctl show-user alice -P Linger')).toBe('no');
  });

  it('a lingering user without session is lingering', async () => {
    await run('loginctl enable-linger bob');
    expect(await run('loginctl show-user bob -P State')).toBe('lingering');
    expect(await run('loginctl list-users')).toMatch(/^1001 bob$/m);
  });
});

describe('actions', () => {
  it('terminate-session ends the session', async () => {
    const id = await aliceSession();
    expect(await run(`loginctl terminate-session ${id}`)).toBe('');
    expect(await run('loginctl list-sessions')).not.toContain('alice');
  });

  it('terminate-user ends every session of the user', async () => {
    expect(await run('loginctl terminate-user alice')).toBe('');
    expect(await run('loginctl list-sessions')).not.toContain('alice');
  });

  it('kill-user and kill-session with the default signal end the session', async () => {
    const id = await aliceSession();
    expect(await run(`loginctl kill-session ${id}`)).toBe('');
    expect(await run('loginctl list-sessions')).not.toContain('alice');
  });

  it('a signal that does not terminate leaves the session', async () => {
    const id = await aliceSession();
    await run(`loginctl kill-session -s CONT ${id}`);
    expect(await run('loginctl list-sessions')).toContain('alice');
  });
});

describe('lock and unlock set LockedHint', () => {
  it('lock-session locks one session, unlock-session releases it', async () => {
    const id = await aliceSession();
    expect(await run(`loginctl show-session -P LockedHint ${id}`)).toBe('no');
    await run(`loginctl lock-session ${id}`);
    expect(await run(`loginctl show-session -P LockedHint ${id}`)).toBe('yes');
    await run(`loginctl unlock-session ${id}`);
    expect(await run(`loginctl show-session -P LockedHint ${id}`)).toBe('no');
  });

  it('lock-sessions locks them all, unlock-sessions releases them all', async () => {
    const id = await aliceSession();
    await run('loginctl lock-sessions');
    expect(await run(`loginctl show-session -P LockedHint ${id}`)).toBe('yes');
    await run('loginctl unlock-sessions');
    expect(await run(`loginctl show-session -P LockedHint ${id}`)).toBe('no');
  });
});

describe('authorization', () => {
  it('a user cannot terminate the session of another user', async () => {
    const id = await aliceSession();
    expect(await run(`su - bob -c "loginctl terminate-session ${id}"`)).toBe('Failed to issue method call: Interactive authentication required.');
    expect(await run('loginctl list-sessions')).toContain('alice');
  });

  it('a user cannot kill another user, change linger or lock the sessions', async () => {
    expect(await run('su - bob -c "loginctl kill-user alice"')).toBe('Could not kill user: Interactive authentication required.');
    expect(await run('su - bob -c "loginctl enable-linger alice"')).toBe('Could not enable linger: Interactive authentication required.');
    expect(await run('su - bob -c "loginctl lock-sessions"')).toBe('Could not lock sessions: Interactive authentication required.');
  });

  it('anyone can read', async () => {
    expect(await run('su - bob -c "loginctl list-sessions"')).toContain('alice');
  });
});
