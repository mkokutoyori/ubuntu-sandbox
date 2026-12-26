set lines 170 serveroutput on
select remainder(1,2) a, remainder(3,2) b, remainder(5,2) c, remainder(-1,2) d, remainder(-3,2) e, remainder(2.5,1) f, remainder(3.5,1) g, remainder(1f,2) h, remainder(3f,2) i, remainder(5,-2) j from dual;
select remainder(a1 => 5, a2 => 2) from dual;
select remainder(n2 => 5, n1 => 2) from dual;
select nanvl(a1 => 5, a2 => 2) from dual;
begin dbms_output.put_line(remainder(1,2) || ' ' || remainder(3,2) || ' ' || remainder(5,2)); end;
/
select listagg(remainder(2*level-1,2), ' ') within group (order by level) r from dual connect by level < 14;
declare s varchar2(200); a number; b number := 2;
begin
  for i in 1..13 loop a := 2*i-1; s := s || ' ' || remainder(a,b); end loop; dbms_output.put_line(s); s := '';
  for i in 1..13 loop a := -(2*i-1); s := s || ' ' || remainder(a,b); end loop; dbms_output.put_line(s); s := '';
  for i in 1..13 loop a := i-0.5; s := s || ' ' || remainder(a,1); end loop; dbms_output.put_line(s); s := '';
  for i in 1..13 loop a := (2*i-1)*5; s := s || ' ' || remainder(a,10); end loop; dbms_output.put_line(s); 
end;
/
