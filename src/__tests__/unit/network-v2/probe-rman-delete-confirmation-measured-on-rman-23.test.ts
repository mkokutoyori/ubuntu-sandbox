/**
 * Measured on RMAN 23.26.4 (Docker container `ora`, pseudo-terminal): DELETE prints a blank line and `List of Backup Pieces` (BP Key, BS Key, Pc#, Cp#, Status, Device Type, Piece Name)
 * with or without NOPROMPT. Without it a blank line and `Do you really want to delete the above objects (enter YES or NO)? ` follow and the next line is the answer: yes, y, no and n,
 * whatever their case and nothing else around them (`"ye" is an invalid response - please re-enter.`, a trailing `;` or a space is invalid too), an empty line asks again without a
 * message, NO leaves everything in place and prints nothing, YES prints `deleted backup piece`, the handle and `Deleted n objects`. DELETE EXPIRED BACKUP ends with
 * `Deleted n EXPIRED objects`; with nothing to delete (`specification does not match any backup in the repository`) there is no prompt. The ARCHIVELOG listing is followed by two
 * blank lines before the prompt. Not covered: DELETE EXPIRED ARCHIVELOG, DELETE COPY and DELETE inside RUN or a script (answered as NOPROMPT here; the real tool reads the next input line).
 * Discriminated with git stash on src/terminal: 5 of 6 cases fall (the NOPROMPT one too: the list of pieces was missing); the witness is the nothing-to-delete case.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const QUESTION = 'Do you really want to delete the above objects (enter YES or NO)? ';
let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

function shell() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  const run = (line: string) => created.subShell.processLine(line);
  return { run, text: (line: string) => run(line).output.join('\n') };
}

const backup = (s: ReturnType<typeof shell>, tag: string): void => { s.run(`BACKUP TABLESPACE USERS TAG '${tag}';`); };

describe('DELETE without NOPROMPT', () => {
  it('lists the pieces, waits for the answer and keeps the backup until YES', () => {
    const s = shell();
    backup(s, 'MA');
    const first = s.run("DELETE BACKUP TAG 'MA';");
    expect(first.output.join('\n')).toMatch(/List of Backup Pieces\nBP Key  BS Key  Pc# Cp# Status      Device Type Piece Name\n------- ------- --- --- ----------- ----------- ----------\n1 {7}1 {7}1 {3}1 {3}AVAILABLE {3}DISK {8}\S+MA\S+\.bkp/);
    expect(first.output.join('\n')).not.toContain('deleted backup piece');
    expect(first.prompt).toBe(QUESTION);
    expect(s.text("LIST BACKUP SUMMARY;")).not.toContain('Deleted');
    const answered = s.run('yes');
    expect(answered.output).toContain('deleted backup piece');
    expect(answered.output).toContain('Deleted 1 objects');
    expect(answered.prompt).toBe('RMAN> ');
  });

  it('answers: invalid text asks again with the message, an empty line asks again silently, NO deletes nothing', () => {
    const s = shell();
    backup(s, 'MB');
    s.run("DELETE BACKUP TAG 'MB';");
    for (const bad of ['maybe', 'ye', 'n;', 'No ']) {
      const refused = s.run(bad);
      expect(refused.output).toEqual([`"${bad}" is an invalid response - please re-enter.`]);
      expect(refused.prompt).toBe(QUESTION);
    }
    const blank = s.run('');
    expect(blank.output).toEqual([]);
    expect(blank.prompt).toBe(QUESTION);
    const no = s.run('NO');
    expect(no.output).toEqual([]);
    expect(no.prompt).toBe('RMAN> ');
    expect(s.text("DELETE BACKUP TAG 'MB';")).toContain('List of Backup Pieces');
  });

  it('accepts y in any case', () => {
    const s = shell();
    backup(s, 'MC');
    s.run("DELETE BACKUP TAG 'MC';");
    expect(s.text('Y')).toContain('Deleted 1 objects');
  });

  it('WITNESS: NOPROMPT lists too, deletes at once and never asks', () => {
    const s = shell();
    backup(s, 'MD');
    const out = s.run("DELETE NOPROMPT BACKUP TAG 'MD';");
    expect(out.output.join('\n')).toContain('List of Backup Pieces');
    expect(out.output).toContain('deleted backup piece');
    expect(out.prompt).toBe('RMAN> ');
  });

  it('WITNESS: nothing to delete prints the specification message and does not ask', () => {
    const s = shell();
    const out = s.run("DELETE BACKUP TAG 'NOPE';");
    expect(out.output.join('\n')).toContain('specification does not match any backup in the repository');
    expect(out.prompt).toBe('RMAN> ');
  });

  it('DELETE EXPIRED BACKUP counts EXPIRED objects once confirmed', () => {
    const s = shell();
    const made = s.text("BACKUP TABLESPACE USERS TAG 'ME';");
    const handle = /piece handle=(\S+)/.exec(made)![1];
    lab.sh(lab.prod, `rm -f ${handle}`);
    s.run('CROSSCHECK BACKUP;');
    const asked = s.run('DELETE EXPIRED BACKUP;');
    expect(asked.output.join('\n')).toMatch(/EXPIRED {5}DISK/);
    expect(asked.prompt).toBe(QUESTION);
    expect(s.text('yes')).toContain('Deleted 1 EXPIRED objects');
  });
});
