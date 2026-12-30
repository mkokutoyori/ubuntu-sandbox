/**
 * The vocabulary of a FortiOS context depends on the object being edited, not
 * on what the configuration holds at that instant.
 *
 * Measured at the Import of the lab 25-siege-tp of the FortiGate book: the
 * table of commands of a context was rebuilt 266 times for 2403 lines, because
 * its key carried the names it offers (the entries of the table, every
 * referenced object, the interfaces, the open sessions), read again before each
 * line. Those names are now read when `?`, Tab or the analysis asks for them.
 * The key had holes besides: a nested table was known by its short path, so
 * `dlp filepattern > entries` and `application list > entries` were one context
 * as soon as they held the same keys, and `?` no longer offered `move` in the
 * second (the command itself still ran); and what it forgot (the rules of
 * `system sdwan service`, the rights of the administrator) stayed what it was
 * at the first question.
 *
 * Discriminated against 67019a8a9: 5 cases of 8 fall there (the count, the two
 * nested tables, the SD-WAN rule, the rights). Pass either way, as witnesses
 * that what is offered follows the configuration: the entry just created, the
 * object just created, the interface just created.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { CommandTable } from '@/cli/CommandTable';

let fw: FortiGate;
beforeEach(() => { fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0); });
afterEach(() => { vi.restoreAllMocks(); });

async function type(...lines: string[]): Promise<string[]> {
  const answers: string[] = [];
  for (const line of lines) answers.push(await fw.executeCommand(line));
  return answers;
}

describe('a context is built once', () => {
  it('ten entries of a table do not rebuild it ten times', async () => {
    const address = (n: number) => [`edit "H${n}"`, `set subnet 10.0.0.${n} 255.255.255.255`, 'set comment "x"', 'next'];
    await type('config firewall address', ...address(1));
    const declare = vi.spyOn(CommandTable.prototype, 'declare');
    await type(...Array.from({ length: 10 }, (_, index) => address(index + 2)).flat());
    expect(declare).not.toHaveBeenCalled();
    expect(await fw.executeCommand('show')).toContain('edit "H11"');
  });
});

describe('two nested tables of the same name are two contexts', () => {
  it('`move` is offered in an application list, whatever was opened before', async () => {
    await type('config application list', 'edit "A"', 'config entries',
      'edit 1', 'set action block', 'next', 'edit 2', 'set action pass', 'next', 'end', 'end');
    await type('config dlp filepattern', 'edit 3', 'set name "P"', 'config entries', 'edit "1"', 'next', 'edit "2"', 'next');
    expect(fw.cliHelp('')).not.toContain('move');
    await type('end', 'end', 'config application list', 'edit "A"', 'config entries');
    expect(fw.cliHelp('')).toContain('move');
  });

  it('a file pattern is named, a dictionary entry is numbered', async () => {
    await type('config dlp dictionary', 'edit "D"', 'config entries');
    expect(fw.cliHelp('edit ')).toContain('Entry ID.');
    await type('end', 'end', 'config dlp filepattern', 'edit 3', 'config entries');
    expect(fw.cliHelp('edit ')).toContain('Entry name.');
  });
});

describe('what is offered is read when it is asked', () => {
  it('an SD-WAN rule created since the last question', async () => {
    await type('config system sdwan', 'set status enable', 'config members', 'edit 1', 'set interface "wan1"', 'next', 'end', 'end');
    expect(fw.cliHelp('diagnose sys sdwan service4 ')).not.toContain('Configured sdwan');
    await type('config system sdwan', 'config service', 'edit 77', 'set name "R77"', 'set dst "all"', 'set priority-members 1', 'next', 'end', 'end');
    expect(fw.cliHelp('diagnose sys sdwan service4 ')).toContain('77');
  });

  it('the rights of an administrator changed since the last question', async () => {
    const shell = fw.getShell();
    await type('config system accprofile', 'edit "ops"', 'set secfabgrp read', 'set fwgrp read-write', 'next', 'end',
      'config system admin', 'edit "olga"', 'set accprofile "ops"', 'set password "Fortinet123"', 'next', 'end');
    shell.setAdminIdentity('olga');
    expect(fw.cliHelp('config ')).toContain('firewall');
    shell.setAdminIdentity(null);
    await type('config system accprofile', 'edit "ops"', 'set fwgrp none', 'next', 'end');
    shell.setAdminIdentity('olga');
    expect(fw.cliHelp('config ')).not.toContain('firewall');
  });

  it('witness: the entry just created', async () => {
    await type('config firewall address', 'edit "NEW"', 'next');
    expect(fw.cliHelp('edit ')).toContain('NEW');
  });

  it('witness: the object a rule may name', async () => {
    await type('config firewall policy', 'edit 1');
    expect(fw.cliHelp('set srcaddr ')).not.toContain('NEW');
    await type('abort', 'config firewall address', 'edit "NEW"', 'next', 'end', 'config firewall policy', 'edit 1');
    expect(fw.cliHelp('set srcaddr ')).toContain('NEW');
  });

  it('witness: the interface just created', async () => {
    expect(fw.cliHelp('diagnose hardware deviceinfo nic ')).not.toContain('VLAN7');
    await type('config system interface', 'edit "VLAN7"', 'set vdom "root"', 'set interface "port1"', 'set vlanid 7', 'next', 'end');
    expect(fw.cliHelp('diagnose hardware deviceinfo nic ')).toContain('VLAN7');
  });
});
