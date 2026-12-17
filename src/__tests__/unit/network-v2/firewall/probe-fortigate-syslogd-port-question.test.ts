/*
 * Probe: leaving `config log syslogd setting` with a UDP port other than 514 asks, as a real FortiOS 7.6.2 build3462 does
 * (families capture, entries 131-145): "Port 0 is different from default port 514." / "Confirm to use port 0 instead?" /
 * "Do you want to continue? (y/n)". Any answer but y puts the port back ("Port set to 514") and the object is left; the box read
 * the next line of the capture (`config log fortianalyzer setting`) as that answer, so the four lines after it ran at the top
 * level ("Unknown action 0"). y keeps the port.
 * Hints are off, as in the differential harness.
 * Before the change 3 of 4 cases fell (git stash). The witness passes either way: port 514 leaves without a question.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

beforeEach(() => { setHintsEnabled(false); });
afterEach(() => { setHintsEnabled(true); });

function shell(): FortiShell {
  return new FortiShell(new FortiGate('firewall-fortinet', 'FGT', 0, 0));
}

function lab(): { fw: FortiGate; sh: FortiShell } {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  return { fw, sh: new FortiShell(fw) };
}

const collector = (port: string) => ['config log syslogd setting', 'set status enable', 'set server 10.0.0.9', `set port ${port}`];

describe('config log syslogd setting: a UDP port other than 514', () => {
  it('is questioned when the object is left', () => {
    const sh = shell();
    const answers = [...collector('0'), 'end'].map(line => sh.execute(line));
    expect(answers[4]).toBe('Port 0 is different from default port 514.\nConfirm to use port 0 instead?\nDo you want to continue? (y/n)');
    expect(sh.getPrompt()).toBe('');
  });

  it('any answer but y puts 514 back and leaves the object, as the capture shows', () => {
    const sh = shell();
    const answers = [...collector('0'), 'end', 'config log fortianalyzer setting', 'set status enable', 'get log syslogd setting']
      .map(line => sh.execute(line));
    expect(answers[5]).toBe('Port set to 514');
    expect(answers[6]).toBe('Unknown action 0');
    expect(answers[7]).toMatch(/^port\s+: 514$/m);
  });

  it('y keeps the port', () => {
    const { fw, sh } = lab();
    const answers = [...collector('1514'), 'end', 'y', 'get log syslogd setting'].map(line => sh.execute(line));
    expect(answers[5]).toBe('');
    expect(answers[6]).toMatch(/^port\s+: 1514$/m);
    expect(fw.getSyslogAgent().listServers().some(server => server.port === 1514)).toBe(true);
  });

  it('witness: port 514 leaves without a question', () => {
    const sh = shell();
    const answers = [...collector('514'), 'end'].map(line => sh.execute(line));
    expect(answers[4]).toBe('');
  });
});
