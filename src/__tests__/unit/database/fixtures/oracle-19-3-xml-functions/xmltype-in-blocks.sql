set lines 170 pages 100 long 2000 define off
set serveroutput on
declare
  x xmltype := xmltype('<a><b>1</b><b>2</b></a>');
  y xmltype;
  c clob;
begin
  dbms_output.put_line(x.getstringval());
  dbms_output.put_line(x.extract('/a/b[2]/text()').getstringval());
  dbms_output.put_line(x.existsnode('/a/c'));
  c := x.getclobval();
  dbms_output.put_line(length(c));
  select xmlelement("k", 1) into x from dual;
  dbms_output.put_line(x.getstringval());
  y := x.extract('/k');
  dbms_output.put_line(y.getrootelement());
  dbms_output.put_line(nvl(length(y.getstringval()), 0));
  y := xmltype.createxml('<z>4</z>');
  dbms_output.put_line(y.extract('/z/text()').getnumberval());
  x := xmltype('<z>');
end;
/
declare
  x xmltype;
begin
  x := xmltype('<z></y>');
exception
  when others then dbms_output.put_line(sqlcode);
end;
/
create table system.zx (id number, x xmltype);
declare
  x xmltype := xmltype('<a><b>1</b></a>');
begin
  insert into system.zx values (1, x);
  for r in (select id, x from system.zx) loop
    dbms_output.put_line(r.id || ':' || r.x.getstringval());
  end loop;
end;
/
select id, x from system.zx;
select xmltype.createxml('<a><b/></a>') y from dual;
select length(xmltype('<a><b/></a>')) y, length(xmltype('<a><b/></a>').getstringval()) z from dual;
drop table system.zx purge;
