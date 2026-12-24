/*
 * Probe - when SQL*Plus runs what it has collected, measured on Oracle Database 19c Enterprise Edition 19.3.0.0.0 (container `o19c`, captures pl1:
 * each input piped into `sqlplus -s system/oracle@//localhost:1521/ORCL`, two of them starting a script that ends in the middle of a statement).
 *
 * What 19c does. A PL/SQL block or a PL/SQL unit (CREATE PROCEDURE ...) runs only at the `/` that follows it, even when it fits on one line and even
 * after its closing END;: the lines typed between END; and `/` are part of the block, SQL*Plus commands and EXIT included (PROMPT then `/` is a
 * PLS-00103 at that line and column). A `.` alone ends the block, or a SQL statement, without running it: the next command runs and `/` or LIST then
 * finds it in the buffer, END; included. A blank line ends a SQL statement the same way, while a blank line inside a block is kept. A second `/` runs
 * the buffer again. Nothing collected runs at the end of the input, a statement without its `;` included, and a script that ends in the middle of a
 * statement leaves SQL*Plus collecting it, so the next line typed continues it. A query row tab is expanded (the simulator starts with TAB OFF, see
 * TODO.md). u2 compares the position of the error and the lines after it, not its text: 19c writes `ORA-00933: SQL command not properly ended` where the simulator
 * writes the 23ai `ORA-03049` (TODO.md, the column-width entry, point 6).
 *
 * Discriminated with `git stash`: 11 of the 18 cases fail before the change (s1, s3, s10, u1: a block ran at its END;, s2: a statement piped without
 * its `;` ran at the end of the input, s4: the PROMPT after END; ran as a command and the block before it, s5, u3: `.` was a line of the block,
 * s12, u3: LIST lost the `;` of END;, u4: a blank line threw the statement away, u5: `.` was a line of the statement). The seven that pass either
 * way: s11 and u2 are the SQL path, which this change keeps (a statement collected without `;` runs at `/`; a script that ends in the middle of
 * one leaves it collecting), and s6, s7, s8, s9, u6 print the same thing because the old code ran the block at END; and then swallowed the `/`
 * that followed it — they are here to keep a fix from running a block twice.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const CONNECT = 'system/oracle';
const expandTabs = (line: string): string => line.replace(/^\t/, '        ');
const ERROR_TEXT_LEFT_OUT = new Set(['u2']);
const positionAndTail = (lines: readonly string[]): string[] => [...lines.slice(0, 3), ...lines.slice(-3)];

interface PipedCase {
  readonly name: string;
  readonly input: string;
  readonly output: readonly string[];
}

const PIPED_CASES: readonly PipedCase[] = [
  { name: 's1', input: 'BEGIN\nNULL;\nEND;\n', output: ['[exit 0]'] },
  { name: 's2', input: 'SELECT 1 AS one FROM dual\n', output: ['[exit 0]'] },
  { name: 's3', input: 'BEGIN NULL; END;\n', output: ['[exit 0]'] },
  { name: 's4', input: 'BEGIN\nNULL;\nEND;\nPROMPT after\n/\n', output: ['PROMPT after', '*', 'ERROR at line 4:', 'ORA-06550: line 4, column 1:', 'PLS-00103: Encountered the symbol "PROMPT"', '', '', '[exit 0]'] },
  { name: 's5', input: 'BEGIN\nNULL;\nEND;\n.\nPROMPT mid\n/\n', output: ['mid', '', 'PL/SQL procedure successfully completed.', '', '[exit 0]'] },
  { name: 's6', input: 'BEGIN NULL; END;\n/\n', output: ['', 'PL/SQL procedure successfully completed.', '', '[exit 0]'] },
  { name: 's7', input: 'BEGIN\nNULL;\n\nEND;\n/\n', output: ['', 'PL/SQL procedure successfully completed.', '', '[exit 0]'] },
  { name: 's8', input: 'CREATE OR REPLACE PROCEDURE zp AS BEGIN NULL; END;\n/\nDROP PROCEDURE zp;\n', output: ['', 'Procedure created.', '', '', 'Procedure dropped.', '', '[exit 0]'] },
  { name: 's9', input: 'DECLARE\n  x NUMBER;\nBEGIN\n  x := 1;\nEND;\n/\n/\n', output: ['', 'PL/SQL procedure successfully completed.', '', '', 'PL/SQL procedure successfully completed.', '', '[exit 0]'] },
  { name: 's10', input: 'BEGIN\nNULL;\nEND;\nEXIT\n', output: ['[exit 0]'] },
  { name: 's11', input: 'SELECT 1 AS one FROM dual\n/\n', output: ['', '       ONE', '----------', '\t 1', '', '[exit 0]'] },
  { name: 's12', input: 'BEGIN\n  NULL;\nEND;\n/\nLIST\n', output: ['', 'PL/SQL procedure successfully completed.', '', '  1  BEGIN', '  2    NULL;', '  3* END;', '[exit 0]'] },
  { name: 'u1', input: '@/tmp/pl1/b1.sql\nPROMPT x\n/\n', output: ['PROMPT x', '*', 'ERROR at line 4:', 'ORA-06550: line 4, column 1:', 'PLS-00103: Encountered the symbol "PROMPT"', '', '', '[exit 0]'] },
  { name: 'u2', input: '@/tmp/pl1/b2.sql\nPROMPT y\n/\n', output: ['PROMPT y', '       *', 'ERROR at line 3:', 'ORA-00933: SQL command not properly ended', '', '', '[exit 0]'] },
  { name: 'u3', input: 'BEGIN\nNULL;\nEND;\n.\nLIST\n', output: ['  1  BEGIN', '  2  NULL;', '  3* END;', '[exit 0]'] },
  { name: 'u4', input: 'SELECT 1 AS one\nFROM dual\n\nPROMPT z\n/\n', output: ['z', '', '       ONE', '----------', '\t 1', '', '[exit 0]'] },
  { name: 'u5', input: 'SELECT 1 AS one FROM dual\n.\n/\n', output: ['', '       ONE', '----------', '\t 1', '', '[exit 0]'] },
  { name: 'u6', input: 'BEGIN NULL; END;\n/\n/\n', output: ['', 'PL/SQL procedure successfully completed.', '', '', 'PL/SQL procedure successfully completed.', '', '[exit 0]'] },
];

async function labServer(): Promise<LinuxServer> {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const server = new LinuxServer('linux-server', 'DB', 0, 0);
  await server.executeCommand('mkdir -p /tmp/pl1');
  await server.executeCommand(`cat > /tmp/pl1/b1.sql <<'LAB_EOF'\nBEGIN\nNULL;\nEND;\nLAB_EOF`);
  await server.executeCommand(`cat > /tmp/pl1/b2.sql <<'LAB_EOF'\nSELECT 1 AS one\nFROM dual\nLAB_EOF`);
  return server;
}

describe('what SQL*Plus runs, and when, as 19c does it', () => {
  let server: LinuxServer;
  beforeEach(async () => { server = await labServer(); });

  for (const entry of PIPED_CASES) {
    it(entry.name, async () => {
      await server.executeCommand(`cat > /tmp/pl1/${entry.name}.in <<'LAB_EOF'\n${entry.input.replace(/\n$/, '')}\nLAB_EOF`);
      const screen = await server.executeCommand(`sqlplus -s ${CONNECT} < /tmp/pl1/${entry.name}.in; echo "[exit $?]"`);
      const expected = entry.output.map(expandTabs);
      const printed = screen.split('\n');
      if (ERROR_TEXT_LEFT_OUT.has(entry.name)) expect(positionAndTail(printed)).toEqual(positionAndTail(expected));
      else expect(printed).toEqual(expected);
    });
  }
});
