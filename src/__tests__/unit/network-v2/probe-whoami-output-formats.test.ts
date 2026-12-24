/**
 * Probe — `whoami /fo table|list|csv` and `/nh`, and several sections in one call.
 *
 * Measured before the change: whoami read its first argument only. `whoami /groups /fo list`,
 * `/fo csv`, `/nh` and `whoami /groups zorglub` all printed the group table, and `whoami /user
 * /groups` printed the user section alone; so `whoami /groups /fo csv | ConvertFrom-Csv` had no
 * `Group Name` column to read.
 *
 * Authorities. The syntax `whoami {[/user] [/groups] [/claims] [/priv]} [/fo <format>] [/nh]`, the
 * three formats and "/nh … valid only for table and CSV formats": official_docs windows-commands,
 * page whoami. The list layout (one `Label: value` block per entry, labels padded so that values
 * start two columns after the longest label, blank line between entries, the section title and its
 * dashes kept) from a captured `whoami /all /fo list` (securityinternals.blogspot.com, 2014). The CSV
 * header row of column names, which `ConvertFrom-Csv` turns into properties, from a published script
 * that reads `whoami /groups /FO CSV | ConvertFrom-Csv` by its column name; the header repeated after
 * an empty line for each section, and `/nh` removing it, from the pg-fl.jp whoami reference. What no
 * capture gives (the wording of a refused `/fo` value or of `/nh` with `/fo list`) answers with the
 * generic `ERROR: Invalid argument/option` of the Windows command-line tools, recorded in TODO.md.
 *
 * Discrimination (git stash of src/network): 7 of the 9 cases fail before the change. Two pass either
 * way: the witness (the default table is unchanged) and `whoami /fo list` without a section, which
 * was already refused with the same message.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Console } from './_helpers/windowsConsole';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

async function standardUser(): Promise<WindowsPC> {
  const pc = new WindowsPC('windows-pc', 'PC1');
  pc.setCurrentUser('User');
  return pc;
}

describe('whoami output formats', () => {
  beforeEach(() => restoreProductionDefaults());

  it('witness: the default table keeps its header and its rule', async () => {
    const out = await (await standardUser()).executeCmdCommand('whoami /groups');
    expect(out).toMatch(/^Group Name\s+Type\s+SID\s+Attributes$/m);
    expect(out).toMatch(/^=+ =+ =+ =+$/m);
  });

  it('/fo list prints one block per group, values aligned two columns after the longest label', async () => {
    const lines = (await (await standardUser()).executeCmdCommand('whoami /groups /fo list')).split('\n');
    expect(lines.slice(0, 8)).toEqual([
      '', 'GROUP INFORMATION', '-----------------', '',
      'Group Name: Mandatory Label\\Medium Mandatory Level', 'Type:       Label', 'SID:        S-1-16-8192', 'Attributes: ',
    ]);
    expect(lines[8]).toBe('');
    expect(lines[9]).toBe('Group Name: Everyone');
    expect(lines[10]).toBe('Type:       Well-known group');
  });

  it('/fo list pads each section by its own labels', async () => {
    const pc = await standardUser();
    expect((await pc.executeCmdCommand('whoami /user /fo list')).split('\n').slice(4)).toEqual([
      'User Name: PC1\\User', expect.stringMatching(/^SID: {7}S-1-5-21-/),
    ]);
    expect((await pc.executeCmdCommand('whoami /priv /fo list')).split('\n').slice(4, 7)).toEqual([
      expect.stringMatching(/^Privilege Name: Se\w+Privilege$/), expect.stringMatching(/^Description: {4}\S/), expect.stringMatching(/^State: {10}(Enabled|Disabled)$/),
    ]);
  });

  it('/fo csv prints a header row of column names and quoted cells, without the section title', async () => {
    const lines = (await (await standardUser()).executeCmdCommand('whoami /groups /fo csv')).split('\n');
    expect(lines[0]).toBe('"Group Name","Type","SID","Attributes"');
    expect(lines[1]).toBe('"Mandatory Label\\Medium Mandatory Level","Label","S-1-16-8192",""');
    expect(lines).toContain('"BUILTIN\\Users","Alias","S-1-5-32-545","Mandatory group, Enabled by default, Enabled group"');
    expect(lines.join('\n')).not.toMatch(/GROUP INFORMATION/);
  });

  it('PowerShell reads the CSV by its column names', async () => {
    const console = await Console.open(await standardUser());
    await console.run('powershell');
    const out = await console.run('whoami /groups /fo csv | ConvertFrom-Csv | Where-Object SID -eq S-1-5-32-545 | Select-Object -ExpandProperty "Group Name"');
    expect(out).toMatch(/^BUILTIN\\Users$/m);
  });

  it('/nh drops the header row in csv, and the header and its rule in table', async () => {
    const pc = await standardUser();
    const csv = (await pc.executeCmdCommand('whoami /groups /fo csv /nh')).split('\n');
    expect(csv[0]).toBe('"Mandatory Label\\Medium Mandatory Level","Label","S-1-16-8192",""');
    const table = await pc.executeCmdCommand('whoami /groups /nh');
    expect(table).toMatch(/^GROUP INFORMATION$/m);
    expect(table).not.toMatch(/^Group Name/m);
    expect(table).not.toMatch(/^====/m);
    expect(table).toMatch(/^Everyone\s+Well-known group\s+S-1-1-0\s+/m);
  });

  it('several sections print in one call, each with its own header in csv', async () => {
    const pc = await standardUser();
    const both = await pc.executeCmdCommand('whoami /groups /user');
    expect(both.indexOf('USER INFORMATION')).toBeGreaterThanOrEqual(0);
    expect(both.indexOf('GROUP INFORMATION')).toBeGreaterThan(both.indexOf('USER INFORMATION'));
    const csv = (await pc.executeCmdCommand('whoami /user /priv /fo csv')).split('\n');
    expect(csv[0]).toBe('"User Name","SID"');
    expect(csv[2]).toBe('');
    expect(csv[3]).toBe('"Privilege Name","Description","State"');
  });

  it('a word or a format whoami does not have is refused, not ignored', async () => {
    const pc = await standardUser();
    expect(await pc.executeCmdCommand('whoami /groups /fo xml')).toBe("ERROR: Invalid argument/option - 'xml'.\nType \"WHOAMI /?\" for usage.");
    expect(await pc.executeCmdCommand('whoami /groups zorglub')).toBe("ERROR: Invalid argument/option - 'zorglub'.\nType \"WHOAMI /?\" for usage.");
    expect(await pc.executeCmdCommand('whoami /groups /fo list /nh')).toBe("ERROR: Invalid argument/option - '/nh'.\nType \"WHOAMI /?\" for usage.");
  });

  it('/fo without a section is refused', async () => {
    expect(await (await standardUser()).executeCmdCommand('whoami /fo list')).toBe("ERROR: Invalid argument/option - '/fo'.\nType \"WHOAMI /?\" for usage.");
  });
});
