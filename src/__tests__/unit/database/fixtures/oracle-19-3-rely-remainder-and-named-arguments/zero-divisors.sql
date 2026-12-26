set lines 170 serveroutput on
select remainder(5,0) from dual;
select remainder(null,0) from dual;
select remainder(5f,0) x, remainder(5,0d) y, mod(5,0) z, mod(-5,3) t, mod(5.5,-2) u, mod(5f,0) v from dual;
select remainder(1e30,7) a, remainder(0.3,0.1) b, remainder(10,3) c, mod(0.3,0.1) d from dual;
begin dbms_output.put_line(remainder(5,0)); end;
/
begin dbms_output.put_line(mod(5,0)); end;
/
