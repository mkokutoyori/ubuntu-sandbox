/*
 * Probe - PL/SQL SUBTYPE declarations, measured on Oracle Database 19.3 (container ora19, capture cag21).
 *
 * Measured before the change: every block or package that declares a SUBTYPE is refused with PLS-00103, and a NOT NULL variable takes a NULL.
 * What 19.3 does: a subtype carries the constraint of its base (precision, RANGE, NOT NULL), a variable may constrain an unconstrained subtype,
 * another unit reads the subtype of a package specification, and a formal parameter keeps the RANGE but not the precision nor the length.
 *
 * Discrimination (the sources put back to the parent commit): 5 of the 6 cases fail; the WITNESS (the same constraints without a subtype) passes.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let server: LinuxServer;
const sqlplus = async (script: string): Promise<string[]> =>
  (await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset serveroutput on feedback off\n${script}\nEOF`)).split('\n').filter(line => line.trim() !== '');
const VALUE_ERROR = 'ORA-06502: PL/SQL: numeric or value error';

beforeAll(async () => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'DB');
  await sqlplus(`create or replace package p2 is
 subtype money is number(9,2);
 subtype pct is pls_integer range 0..100;
 subtype code is varchar2(3) not null;
 subtype m2 is money;
 procedure p(a pct, b code, c m2, d p2.money);
 procedure run;
end;
/
create or replace package body p2 is
 procedure p(a pct, b code, c m2, d p2.money) is begin dbms_output.put_line(a||b||c||d); end;
 procedure run is x money := 1.239; begin dbms_output.put_line(x); p(5,'abc',1.555,2); p(101,'a',1,1); end;
end;
/`);
});

describe('a SUBTYPE carries the constraints of its base', () => {
  it('WITNESS: a constrained variable refuses what does not fit', async () => {
    expect(await sqlplus("declare x varchar2(3); begin x := 'abcd'; end;\n/")).toContain(`${VALUE_ERROR}: character string buffer too small`);
    expect(await sqlplus('declare x number(5) := 1234567; begin null; end;\n/')).toContain(`${VALUE_ERROR}: number precision too large`);
  });

  it('refuses a value outside the length, the precision or the range', async () => {
    expect(await sqlplus("declare subtype s is varchar2(3); x s; begin x := 'abcd'; end;\n/")).toContain(`${VALUE_ERROR}: character string buffer too small`);
    expect(await sqlplus('declare subtype s is number(5); x s := 1234567; begin null; end;\n/')).toContain(`${VALUE_ERROR}: number precision too large`);
    expect(await sqlplus('declare subtype s is pls_integer range 1..5; x s := 9; begin null; end;\n/')).toContain(VALUE_ERROR);
  });

  it('lets a variable constrain an unconstrained subtype', async () => {
    const screen = await sqlplus('declare subtype n is number; x n(3); begin x := 12.7; dbms_output.put_line(x); x := 1234; end;\n/');
    expect(screen[0]).toBe('13');
    expect(screen).toContain(`${VALUE_ERROR}: number precision too large`);
  });

  it('refuses a NULL in a NOT NULL subtype', async () => {
    expect(await sqlplus('declare subtype s is varchar2(3) not null; x s; begin null; end;\n/')).toContain('PLS-00218: a variable declared NOT NULL must have an initialization assignment');
    expect(await sqlplus("declare subtype s is varchar2(3) not null; x s := 'a'; begin x := null; end;\n/")).toContain('PLS-00382: expression is of wrong type');
  });

  it('keeps the range of a formal parameter, not its precision nor its length', async () => {
    const screen = await sqlplus('exec p2.run');
    expect(screen.slice(0, 2)).toEqual(['1.24', '5abc1.5552']);
    expect(screen).toContain(VALUE_ERROR);
    expect(await sqlplus("exec p2.p(1,'abcd',1,1)")).toEqual(['1abcd11']);
  });

  it('reads the subtype of a package specification from another unit', async () => {
    const screen = await sqlplus('declare x p2.money; y p2.pct; begin x := 12.345; dbms_output.put_line(x); y := 200; end;\n/');
    expect(screen[0]).toBe('12.35');
    expect(screen).toContain(VALUE_ERROR);
  });
});
