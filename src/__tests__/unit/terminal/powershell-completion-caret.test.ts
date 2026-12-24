/*
 * Sonde — PowerShell lit le texte autour du curseur : on complete ce qui precede le curseur, le menu existe, et accepter remplace
 * jusqu'a la fin du mot qui le contient. Avant le correctif : 3 cas sur 3 tombent (ni getCompletionItems ni completionEnd).
 * Temoin : sans curseur, la fin de ligne reste la fin du remplacement.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
});

const open = () => PowerShellSubShell.create(new WindowsPC('windows-pc', 'ps-caret', 0, 0)).subShell;

describe('PowerShell caret-aware completion', () => {
  it('the menu completes what precedes the caret', () => {
    const items = open().getCompletionItems('Get-Proc Get-Service', 8).map((item) => item.text);
    expect(items).toContain('Get-Process');
  });
  it('the replaced range reaches the end of the word under the caret', () => {
    const shell = open();
    expect(shell.completionStart('Get-ProcXXX | Out-Null', 8)).toBe(0);
    expect(shell.completionEnd('Get-ProcXXX | Out-Null', 8)).toBe(11);
  });
  it('witness: without a cursor the end of the line is the end of the replacement', () => {
    expect(open().completionEnd('Get-Proc')).toBe(8);
  });
});
