/**
 * Probe: `auditpol /get /category:<names>` prints only the named categories, `/get /subcategory:<names>` prints the named
 * subcategories under their category heading, both accept comma separated lists (typed in PowerShell between apostrophes: a
 * list quoted item by item is an array, and NativeCommandParameterBinder.cs of PowerShell 7.6 cuts it on its spaces) and `*` still prints everything; the column header is aligned on the setting column of the rows.
 *
 * Measured on the simulator before the fix: `/get /category:"Logon/Logoff"` printed the nine categories, and
 * `/get /subcategory:"Logon","File System"` printed only the first subcategory, without its category line. Cases failing before the
 * fix: 4 of 5 (one category, two categories, two subcategories, header alignment). The witness that passes either way is the
 * `/category:*` case, which pins the full listing the old code already printed.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

async function auditpol(args: string): Promise<string[]> {
  const pc = new WindowsPC('windows-pc', 'AUDIT');
  const shell = PowerShellSubShell.create(pc).subShell;
  return (await shell.processLine(`auditpol ${args}`)).output.join('\n').split('\n');
}

describe('auditpol /get filters by category and subcategory', () => {
  it('prints one category only', async () => {
    const lines = await auditpol('/get /category:"Logon/Logoff"');
    expect(lines[2]).toBe('Logon/Logoff');
    expect(lines).toContain('  Logon                                   Success and Failure');
    expect(lines).not.toContain('Object Access');
    expect(lines.filter((line) => /^\S/.test(line))).toEqual(['System audit policy', lines[1], 'Logon/Logoff']);
  });

  it('prints two categories in catalogue order', async () => {
    const lines = await auditpol(`/get '/category:Object Access,Logon/Logoff'`);
    expect(lines.filter((line) => /^\S/.test(line)).slice(2)).toEqual(['Logon/Logoff', 'Object Access']);
  });

  it('prints two subcategories under their category', async () => {
    const lines = await auditpol(`/get '/subcategory:Logon,File System'`);
    expect(lines.slice(2)).toEqual([
      'Logon/Logoff',
      '  Logon                                   Success and Failure',
      'Object Access',
      '  File System                             No Auditing',
    ]);
  });

  it('aligns the header on the setting column', async () => {
    const lines = await auditpol('/get /subcategory:"Logon"');
    expect(lines[1].indexOf('Setting')).toBe(lines[3].indexOf('Success'));
  });

  it('witness: /category:* still prints every category', async () => {
    const lines = await auditpol('/get /category:*');
    expect(lines.filter((line) => /^\S/.test(line)).slice(2)).toHaveLength(9);
  });
});
