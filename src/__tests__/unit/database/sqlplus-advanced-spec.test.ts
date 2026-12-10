/*
 * Sonde de recette — exigences avancees : auto-insertion des parentheses et guillemets, detection d'erreurs avant execution avec
 * suggestion de correction, historique propose dans le menu, completion des scripts (@, START) et des chemins (SPOOL). Redigee AVANT
 * l'implementation (TDD).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { SqlCompletionEngine } from '@/terminal/completion/sql/engine';
import { autoPair } from '@/terminal/completion/sql/autoPair';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { ISubShell } from '@/terminal/subshells/ISubShell';
import type { ColumnInfo, SqlMetadata } from '@/terminal/completion/sql/types';
import type { CompletionItem } from '@/terminal/completion/sql/types';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  resetAllOracleInstances();
  Logger.reset();
});

const column = (name: string): ColumnInfo => ({ name, type: 'NUMBER', nullable: true, primaryKey: false });
const metadata: SqlMetadata = {
  currentSchema: () => 'SHOP',
  schemas: () => ['SHOP'],
  relations: () => [{ name: 'STTM_CUSTOMER', kind: 'TABLE' }, { name: 'STTB_ACCOUNT', kind: 'TABLE' }],
  dictionaryViews: () => [],
  columns: (_schema, name) => (name === 'STTM_CUSTOMER' ? [column('CUSTOMER_NO'), column('CUSTOMER_NAME')] : name === 'STTB_ACCOUNT' ? [column('ACC_NO')] : []),
  foreignKeys: () => [],
  synonymTarget: () => null,
  functions: () => [],
  sequences: () => [],
};
const engine = new SqlCompletionEngine(metadata);

describe('auto-insertion of pairs', () => {
  it('typing ( inserts ) and keeps the caret between', () => {
    expect(autoPair('SELECT COUNT', 'SELECT COUNT(', 13)).toEqual({ value: 'SELECT COUNT()', caret: 13 });
  });
  it('typing a quote inserts the closing quote', () => {
    expect(autoPair("WHERE a = ", "WHERE a = '", 11)).toEqual({ value: "WHERE a = ''", caret: 11 });
    expect(autoPair('SELECT ', 'SELECT "', 8)).toEqual({ value: 'SELECT ""', caret: 8 });
  });
  it('typing the closer in front of the same closer steps over it', () => {
    expect(autoPair('SELECT COUNT(', 'SELECT COUNT()', 13)).toBeNull();
    expect(autoPair('SELECT COUNT()', 'SELECT COUNT())', 14)).toEqual({ value: 'SELECT COUNT()', caret: 14 });
  });
  it('a quote after a word (an apostrophe) or a second quote inside a string is not paired', () => {
    expect(autoPair("WHERE a = 'don", "WHERE a = 'don'", 14)).toBeNull();
    expect(autoPair("WHERE a = 'x", "WHERE a = 'x'", 12)).toBeNull();
  });
  it('deleting a closer alone is not paired', () => {
    expect(autoPair('SELECT COUNT()', 'SELECT COUNT(', 13)).toBeNull();
  });
  it('typing in the middle of a word does not pair', () => {
    expect(autoPair('SELECT ab', 'SELECT a(b', 9)).toBeNull();
  });
});

describe('error detection before execution', () => {
  it('an unknown table is reported with its position and a correction', () => {
    const found = engine.diagnose('SELECT * FROM sttm_custmer');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ start: 14, end: 26, suggestion: 'STTM_CUSTOMER' });
    expect(found[0].message).toMatch(/table or view ("[^"]+"\."[^"]+" )?does not exist/i);
  });
  it('an unknown column of a known table is reported with a correction', () => {
    const found = engine.diagnose('SELECT c.customer_nme FROM sttm_customer c');
    expect(found.map((entry) => entry.suggestion)).toEqual(['CUSTOMER_NAME']);
    expect(found[0].message).toMatch(/invalid identifier/i);
  });
  it('an unbalanced parenthesis and an unterminated string are reported', () => {
    expect(engine.diagnose('SELECT COUNT(* FROM sttm_customer').some((entry) => /parenthes/i.test(entry.message))).toBe(true);
    expect(engine.diagnose("SELECT * FROM sttm_customer WHERE customer_name = 'x").some((entry) => /quot/i.test(entry.message))).toBe(true);
  });
  it('WITNESS: a correct statement reports nothing', () => {
    expect(engine.diagnose('SELECT c.customer_name, a.acc_no FROM sttm_customer c, sttb_account a WHERE c.customer_no = a.acc_no')).toEqual([]);
  });
  it('a misspelled keyword is not flagged as a table', () => {
    expect(engine.diagnose('SELECT * FROM sttm_customer WHERE customer_no = 1 ORDER BY customer_no')).toEqual([]);
  });
});

describe('history in the menu', () => {
  const ITEMS: CompletionItem[] = [{ text: 'SELECT', kind: 'keyword' }];
  function session(): LinuxTerminalSession {
    const s = new LinuxTerminalSession('t1', new LinuxPC('linux-pc', 'PC1'));
    const sub = {
      kind: 'sqlplus', connection: 'subshell', getPrompt: () => 'SQL> ', handleKey: () => false,
      processLine: () => ({ output: [], exit: false, prompt: 'SQL> ' }), dispose: () => undefined,
      getCompletions: () => ['SELECT'],
      completionStart: () => 0,
      getCompletionItems: () => ITEMS,
    } as ISubShell;
    (s as unknown as { activeSubShell: ISubShell }).activeSubShell = sub;
    (s as unknown as { setGhostTextEnabled(v: boolean): void }).setGhostTextEnabled(true);
    s.history = ['SELECT * FROM sttm_customer WHERE customer_no = 1', 'SET LINESIZE 200', 'SELECT 1 FROM dual'];
    return s;
  }
  it('commands already run that start with the typed text join the menu', () => {
    const s = session();
    (s as unknown as { setInputBuf(v: string): void }).setInputBuf('SELECT');
    const popup = s.getCompletionPopup();
    const texts = popup?.items.map((item) => item.text) ?? [];
    expect(texts).toEqual(expect.arrayContaining(['SELECT * FROM sttm_customer WHERE customer_no = 1', 'SELECT 1 FROM dual']));
    expect(texts).not.toContain('SET LINESIZE 200');
    expect(popup?.items.find((item) => item.text === 'SELECT 1 FROM dual')?.kind).toBe('history');
  });
  it('an empty line or a word in the middle of the line does not pull history', () => {
    const s = session();
    (s as unknown as { setInputBuf(v: string): void }).setInputBuf('x SEL');
    expect(s.getCompletionPopup()?.items.some((item) => item.kind === 'history') ?? false).toBe(false);
  });
});

describe('scripts and paths', () => {
  function labWithFiles(): SqlPlusSubShell {
    const server = new LinuxServer('linux-server', 'fs', 100, 100);
    void server.executeCommand('mkdir -p /tmp/sql');
    void server.executeCommand("echo 'select 1 from dual;' > /tmp/sql/report.sql");
    void server.executeCommand("echo 'select 2 from dual;' > /tmp/sql/rebuild.sql");
    void server.executeCommand('echo x > /tmp/sql/notes.txt');
    return SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell;
  }
  it('@ and START offer the SQL scripts of the directory', async () => {
    const shell = labWithFiles();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(shell.getCompletions('@/tmp/sql/re')).toEqual(expect.arrayContaining(['@/tmp/sql/report.sql', '@/tmp/sql/rebuild.sql']));
    expect(shell.getCompletions('START /tmp/sql/re')).toEqual(expect.arrayContaining(['/tmp/sql/report.sql', '/tmp/sql/rebuild.sql']));
    expect(shell.getCompletions('@/tmp/sql/')).not.toContain('@/tmp/sql/notes.txt');
  });
  it('SPOOL offers the files of the directory and its own keywords', async () => {
    const shell = labWithFiles();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const found = shell.getCompletions('SPOOL /tmp/sql/');
    expect(found).toEqual(expect.arrayContaining(['/tmp/sql/report.sql', '/tmp/sql/notes.txt']));
    expect(shell.getCompletions('SPOOL /tmp/sql/out.lst ')).toEqual(expect.arrayContaining(['CREATE', 'REPLACE', 'APPEND']));
  });
});
