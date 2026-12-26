/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-xml-functions holds what was typed at SQL*Plus and what the real server answered: XMLELEMENT, XMLATTRIBUTES, XMLFOREST, XMLAGG ORDER BY,
 * XMLCONCAT, XMLPI, XMLCOMMENT, XMLPARSE, XMLSERIALIZE, the methods of XMLTYPE in SQL and in PL/SQL, EXTRACT, EXTRACTVALUE, EXISTSNODE, XMLQUERY, XMLEXISTS, XMLTABLE, XMLSEQUENCE, DBMS_XMLGEN, and what an XMLTYPE
 * column refuses.
 *
 * Discriminated in a worktree at the previous commit: 7 of 8 cases fail before. The one that passes either way is the WITNESS (a CLOB is printed as typed).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-xml-functions');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the statements answered by the real 19.3', () => {
  it.each(['building-elements', 'layout-and-ddl', 'serialization-and-faults', 'stored-documents-and-paths', 'xml-sequences', 'xmltype-in-blocks', 'xquery-and-tables'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('a CLOB beside the XML values', () => {
  it('WITNESS: keeps its text as it was typed', async () => {
    const lines = await sqlplus(["select to_clob('<a><b>1</b></a>') y from dual;"].join('\n'));
    expect(comparable(lines)).toEqual(['Y', '<a><b>1</b></a>']);
  });
});
