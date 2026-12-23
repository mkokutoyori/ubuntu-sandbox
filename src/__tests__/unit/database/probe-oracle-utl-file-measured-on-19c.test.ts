/**
 * UTL_FILE and the PL/SQL error stack measured on Oracle Database 19c 19.9 (docker, throwaway instance): nine scripts of about 200 blocks replayed in the simulator and compared line by line.
 * Before: invented texts (`file not found or insufficient privileges`), no SYS.UTL_FILE frames, every PUT written at once, one table of open files for all sessions, and FSEEK, FGETPOS, FGETATTR, GET_RAW, PUT_RAW,
 * the NCHAR routines, the named arguments and the UTL_FILE exceptions absent; DBMS_UTILITY.FORMAT_ERROR_BACKTRACE was empty and an error raised inside a handler lost the one it was handling.
 * Discrimination (this file against the sources of the parent commit): 39 of 41 cases fail. The two that pass either way are `reads, writes and closes` (witness) and `forgets the handled error with raise_application_error, unless told to keep it` (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;

const sql = (logon: string, ...lines: string[]) => server.executeCommand(`su - oracle -c "sqlplus -s ${logon}" <<'E'\nset serveroutput on lines 200\n${lines.join('\n')}\nE`);
const said = async (logon: string, ...lines: string[]) => (await sql(logon, ...lines)).split('\n').map(line => line.trimEnd()).filter(Boolean);
const DBA = '/ as sysdba';
const DECLARE = 'declare f utl_file.file_type; g utl_file.file_type; s varchar2(200); r raw(100); n number; m number; b boolean; begin';
const block = async (body: string) => {
  const lines = await said(DBA, `${DECLARE} ${body} end;`, '/');
  const error = lines.indexOf('ERROR at line 1:');
  if (error < 0) return lines.filter(line => line !== 'PL/SQL procedure successfully completed.');
  return lines.slice(error + 1).map(line => line.replace('ORA-06512: at "SYS.UTL_FILE", line ', '@')).filter(line => line !== 'ORA-06512: at line 1');
};
const shell = async (command: string) => (await server.executeCommand(command)).trimEnd();

const NONEXISTENT = 'ORA-29283: invalid file operation: nonexistent file or path [29434]';
const CANNOT_OPEN = 'ORA-29283: invalid file operation: cannot open file [29435]';
const LINK = 'ORA-29283: invalid file operation: link file object is disallowed [29436]';
const ACCESS = 'ORA-29283: invalid file operation: invalid file access [29432]';
const OPENING = ['@536', '@41', '@478'];

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'ORA');
  await server.executeCommand('echo exit | sqlplus -s / as sysdba');
  await server.executeCommand(`su - oracle -c "mkdir /tmp/w /tmp/w/dir; echo l1 > /tmp/w/two.txt; echo l2 >> /tmp/w/two.txt; echo x > /tmp/w/ro.txt; chmod 000 /tmp/w/ro.txt; ln -s /tmp/w/two.txt /tmp/w/lnk"`);
  await sql(DBA, "create directory w as '/tmp/w';", "create directory gone as '/tmp/none';");
});

describe('opening a file', () => {
  it('reads, writes and closes (witness)', async () => {
    expect(await block("f := utl_file.fopen('W','a.txt','w'); utl_file.put_line(f,'bonjour'); utl_file.fclose(f); f := utl_file.fopen('W','a.txt','r'); utl_file.get_line(f,s); dbms_output.put_line(s);")).toEqual(['bonjour']);
    expect(await shell('cat /tmp/w/a.txt')).toBe('bonjour');
  });

  it.each([
    ["'W','none.txt','r'", [NONEXISTENT, ...OPENING]],
    ["'W','ro.txt','r'", [CANNOT_OPEN, ...OPENING]],
    ["'W','ro.txt','w'", [CANNOT_OPEN, ...OPENING]],
    ["'W','lnk','r'", [LINK, ...OPENING]],
    ["'W','dir','w'", [LINK, ...OPENING]],
    ["'GONE','a.txt','w'", [NONEXISTENT, ...OPENING]],
    ["'GONE','a.txt','a'", [NONEXISTENT, '@41', '@512', NONEXISTENT, '@41', '@478']],
    ["'w','two.txt','r'", ['ORA-29280: invalid directory object', '@41', '@478']],
    ["'W','two.txt','q'", ['ORA-29281: invalid mode', '@41', '@478']],
    ["'W','two.txt','r',40000", ['ORA-29287: invalid maximum line size', '@41', '@478']],
    ["'W',null,'r'", ['ORA-29288: invalid file name', '@41', '@478']],
  ])('refuses fopen(%s) with the text and the frames of 19c', async (args, expected) => {
    expect(await block(`f := utl_file.fopen(${args});`)).toEqual(expected);
  });

  it('opens at most 50 files in one session', async () => {
    expect(await block("for i in 1..60 loop f := utl_file.fopen('W','two.txt','r'); n := i; end loop; exception when others then dbms_output.put_line(n||' '||sqlerrm);"))
      .toEqual(['50 ORA-29283: invalid file operation: too many files open [29430]']);
  });

  it('keeps the directory privileges apart: READ alone does not open for writing', async () => {
    await sql(DBA, 'create user zz identified by zz;', 'grant create session to zz;', 'grant read on directory w to zz;');
    expect(await said('zz/zz', "declare f utl_file.file_type; begin f := utl_file.fopen('W','x.txt','w'); end;", '/')).toEqual([
      "declare f utl_file.file_type; begin f := utl_file.fopen('W','x.txt','w'); end;", '*', 'ERROR at line 1:', 'ORA-29289: directory access denied',
      'ORA-06512: at "SYS.UTL_FILE", line 41', 'ORA-06512: at "SYS.UTL_FILE", line 478', 'ORA-06512: at line 1',
    ]);
  });
});

describe('reading and writing', () => {
  it.each([
    ['utl_file.get_line(f,s);', ['ORA-29282: invalid file ID', '@735']],
    ["utl_file.put_line(f,'x');", ['ORA-29282: invalid file ID', '@878']],
    ["f := utl_file.fopen('W','two.txt','r'); utl_file.put_line(f,'x');", [ACCESS, '@148', '@889']],
    ["f := utl_file.fopen('W','two.txt','r'); utl_file.put(f,'x'); utl_file.fclose(f);", [ACCESS, '@148', '@403', '@684']],
    ["f := utl_file.fopen('W','a.txt','w'); utl_file.get_line(f,s);", [ACCESS, '@106', '@746']],
    ["f := utl_file.fopen('W','two.txt','r',2); utl_file.get_line(f,s);", ['ORA-29284: file read error', '@106', '@746']],
    ["f := utl_file.fopen('W','a.txt','w',5); utl_file.put_line(f,'abcde'); utl_file.fclose(f);", ['ORA-29285: file write error', '@77', '@690']],
    ["f := utl_file.fopen('W','a.txt','wb'); utl_file.put_line(f,'abc');", ['ORA-29283: invalid file operation', '@881']],
    ["f := utl_file.fopen_nchar('W','a.txt','w'); utl_file.put_line(f,'x');", ['ORA-29298: Character set mismatch', '@884']],
    ["f := utl_file.fopen('W','two.txt','r'); utl_file.fseek(f,500);", ['ORA-29290: invalid offset specified for seek', '@231', '@1221']],
    ["utl_file.fremove('W','none.txt');", [NONEXISTENT, '@251', '@1230']],
    ["utl_file.frename('W','two.txt','W','ro.txt');", ['ORA-29292: file rename operation failed', '@348', '@1290']],
    ["utl_file.fcopy('W','two.txt','W','b.txt',5,2);", ['ORA-29290: invalid offset specified for seek', '@270', '@1243']],
  ])('refuses %s', async (body, expected) => {
    expect(await block(body)).toEqual(expected);
  });

  it('writes to the disk when the buffer is full, not at each PUT_LINE', async () => {
    expect(await block("f := utl_file.fopen('W','m.txt','w'); for i in 1..30 loop utl_file.put_line(f, rpad('x',99,'x')); if mod(i,10)=0 then utl_file.fgetattr('W','m.txt',b,n,m); dbms_output.put(n||' '); end if; end loop; utl_file.fflush(f); utl_file.fgetattr('W','m.txt',b,n,m); dbms_output.put_line(n||' '||m);"))
      .toEqual(['0 0 2000 3000 4096']);
  });

  it('ends an unterminated last line at the close, never in byte mode', async () => {
    await block("f := utl_file.fopen('W','t.txt','w'); utl_file.put(f,'abc'); utl_file.fclose(f); f := utl_file.fopen('W','b.txt','wb'); utl_file.put_raw(f,'414243'); utl_file.fclose(f);");
    expect(await shell('stat -c %s /tmp/w/t.txt /tmp/w/b.txt')).toBe('4\n3');
  });

  it('writes the buffer of a session that ends without closing, except what PUT still held', async () => {
    await block("f := utl_file.fopen('W','e.txt','w'); utl_file.put_line(f,'x'); utl_file.put(f,'y');");
    expect(await shell('od -c /tmp/w/e.txt | head -1')).toMatch(/^0000000 +x +\\n$/);
  });

  it('moves in the file by bytes and gives raw bytes back', async () => {
    expect(await block("f := utl_file.fopen('W','two.txt','r'); utl_file.get_line(f,s); dbms_output.put_line(utl_file.fgetpos(f)); utl_file.fseek(f,null,-2); utl_file.get_raw(file=>f, len=>3, buffer=>r); dbms_output.put_line(r);")).toEqual(['3', '310A6C']);
  });

  it('nulls the record it closes, so that a copy still looks open', async () => {
    expect(await block("f := utl_file.fopen('W','two.txt','r'); g := f; utl_file.fclose(f); utl_file.fclose(f); if not utl_file.is_open(f) then dbms_output.put_line('closed'); end if; if utl_file.is_open(g) then dbms_output.put_line('copy open'); end if; utl_file.get_line(g,s);"))
      .toEqual(['closed', 'copy open', 'ORA-29282: invalid file ID', '@106', '@746'].slice(2));
  });

  it('catches the exceptions the package declares', async () => {
    expect(await block("f := utl_file.fopen('W','none.txt','r'); exception when utl_file.invalid_path or utl_file.invalid_operation then dbms_output.put_line(sqlcode);")).toEqual(['-29283']);
  });
});

describe('the error stack', () => {
  const REPORT = "dbms_output.put_line('S:'||dbms_utility.format_error_stack||':'); dbms_output.put_line('B:'||dbms_utility.format_error_backtrace||':');";
  const failure = async (...lines: string[]) => {
    const text = await said(DBA, 'create or replace procedure zin is begin\n raise no_data_found; end;\n/', ...lines);
    return text.slice(text.indexOf('ERROR at line 1:') + 1);
  };

  it('gives the stack and the backtrace apart', async () => {
    const lines = await said(DBA, 'create or replace procedure zin is begin\n raise no_data_found; end;\n/', `begin\n zin;\nexception when others then ${REPORT}\nend;\n/`);
    expect(lines.slice(1, -1)).toEqual([
      'S:ORA-01403: no data found', 'ORA-06512: at "SYS.ZIN", line 2', ':', 'B:ORA-06512: at "SYS.ZIN", line 2', 'ORA-06512: at line 2', ':',
    ]);
  });

  it('puts the line of RAISE before the frames of the error it raises again', async () => {
    expect(await failure('begin\n zin;\nexception when others then\n raise;\nend;\n/'))
      .toEqual(['ORA-01403: no data found', 'ORA-06512: at line 4', 'ORA-06512: at "SYS.ZIN", line 2', 'ORA-06512: at line 2']);
  });

  it('chains an error raised in a handler to the one being handled', async () => {
    expect(await failure('begin\n zin;\nexception when others then\n raise too_many_rows;\nend;\n/')).toEqual([
      'ORA-01422: exact fetch returns more than requested number of rows', 'ORA-06512: at line 4', 'ORA-01403: no data found', 'ORA-06512: at "SYS.ZIN", line 2', 'ORA-06512: at line 2',
    ]);
  });

  it('forgets the handled error with raise_application_error, unless told to keep it', async () => {
    expect(await failure("begin\n zin;\nexception when others then\n raise_application_error(-20001,'x');\nend;\n/")).toEqual(['ORA-20001: x', 'ORA-06512: at line 4']);
  });

  it('names the lines of the callers inside one block', async () => {
    expect(await failure('declare\n procedure p is begin zin; end;\nbegin\n p;\nend;\n/'))
      .toEqual(['ORA-01403: no data found', 'ORA-06512: at "SYS.ZIN", line 2', 'ORA-06512: at line 2', 'ORA-06512: at line 4']);
  });

  it('lets an outer handler catch by name the error raised again', async () => {
    expect(await block("begin raise no_data_found; exception when others then raise; end; exception when no_data_found then dbms_output.put_line('caught');")).toEqual(['caught']);
  });

  it('turns NO_DATA_FOUND of a function called from SQL into NULL, in a number column', async () => {
    const lines = await said(DBA, 'create or replace function zf return number is begin raise no_data_found; end;\n/', 'select zf from dual;');
    expect(lines.slice(1)).toEqual(['        ZF', '----------']);
  });

  it('does not fetch a query given to EXECUTE IMMEDIATE without INTO', async () => {
    expect(await block("execute immediate 'select 1/0 from dual'; dbms_output.put_line('parsed');")).toEqual(['parsed']);
  });
});
