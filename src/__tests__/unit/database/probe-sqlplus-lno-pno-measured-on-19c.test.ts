/**
 * SHOW LNO and SHOW PNO, the room BTITLE takes and the COLUMN definitions a CONNECT restores, measured on Oracle 19.9.1 (`sqlplus -s`):
 * the fixture holds the scripts and the answers of the real client, dates replaced by {DATE}. SQL*Plus keeps one line counter: a report
 * sets it, a feedback adds the three lines it prints, SET PAGESIZE shifts it by the difference (`lno -6`), and a report without rows
 * brings the page back to 0. Before the change SHOW LNO and SHOW PNO answered SP2-0158, an old-form BTITLE took one line too many, and
 * CLEAR COLUMNS removed the built-in definitions for the rest of the client.
 *
 * Discrimination: with the sources of the previous commit the 5 cases fail, none passes either way.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import captures from './_sqlplus-report-position-19c.json';

const expandTabs = (line: string): string =>
  line.split('\t').reduce((text, part, index) => (index === 0 ? part : text.padEnd((Math.floor(text.length / 8) + 1) * 8) + part), '');

async function runScript(script: string): Promise<string[]> {
  const server = new LinuxServer('linux-server', 'SRV-DB', 0, 0);
  server.powerOn();
  const output = await server.executeCommand(`NLS_LANG=AMERICAN_AMERICA.US7ASCII sqlplus -s / as sysdba <<'Q'\n${script}Q\n`);
  return output.replace(/\n+$/, '').split('\n').map(line => expandTabs(line).replace(/[A-Z][a-z]{2} [A-Z][a-z]{2} [ \d]\d/, '{DATE}    '));
}

describe('the position of a report in SQL*Plus 19c', () => {
  for (const [name, { script, expected }] of Object.entries(captures)) {
    it(name, async () => {
      expect(await runScript(script)).toEqual(expected);
    });
  }
});
