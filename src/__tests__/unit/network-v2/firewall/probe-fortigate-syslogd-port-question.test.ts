/*
 * Probe: leaving `config log syslogd setting` with a UDP port other than 514 asks, as a real FortiOS 7.6.2 build3462 does
 * (families capture, entries 131-145): "Port 0 is different from default port 514." / "Confirm to use port 0 instead?" /
 * "Do you want to continue? (y/n)". Any answer but y puts the port back ("Port set to 514") and the object is left; the box read
 * the next line of the capture (`config log fortianalyzer setting`) as that answer, so the four lines after it ran at the top
 * level ("Unknown action 0"). y keeps the port.
 * Revised: the first version also asked during the replay of a saved configuration (Import button, `replayConfig`), so the line
 * after `end` was read as the answer and the port went back to 514; a configuration restore answers no question, and the replay
 * now plays its lines as the batch does. The reopen case fell on the first version (git stash on src/network, 1 of 1).
 * Hints are off, as in the differential harness.
 * Before the change 3 of 4 cases fell (git stash). The witness passes either way: port 514 leaves without a question.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import type { Equipment } from '@/network/equipment/Equipment';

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

  it('a saved lab reopens with its port: the replay of the configuration answers no question', async () => {
    const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    for (const line of [...collector('1514'), 'end', 'y', 'config system global', 'set hostname "FGT-LAB"', 'end']) {
      await fw.executeCommand(line);
    }
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map<string, Equipment>([[fw.getId(), fw as Equipment]]), [])));
    const imported = await importTopology(saved);
    expect(imported.warnings).toEqual([]);
    const reopened = [...imported.deviceInstances.values()][0] as FortiGate;
    expect(reopened.getSyslogAgent().listServers().some(server => server.port === 1514)).toBe(true);
    expect(await reopened.executeCommand('get system global')).toMatch(/^hostname\s+: FGT-LAB$/m);
    expect(reopened.getPrompt()).toBe('FGT-LAB # ');
  });

  it('witness: port 514 leaves without a question', () => {
    const sh = shell();
    const answers = [...collector('514'), 'end'].map(line => sh.execute(line));
    expect(answers[4]).toBe('');
  });
});
