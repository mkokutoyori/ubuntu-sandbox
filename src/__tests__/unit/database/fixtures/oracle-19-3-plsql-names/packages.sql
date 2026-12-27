set lines 200
create package zk is x number := zorg; y number := zorg2; procedure p; end;
/
show errors
create or replace package zk is x number; v zorgtype; end;
/
show errors
create or replace package zk is procedure p(a zorgtype); x number := zorg; end;
/
show errors
create or replace package zk is
  g number := 1; k constant number := 2; e exception;
  type t is record(a number);
  procedure p(n in number, m out number);
  function f return number;
end;
/
show errors
create or replace package body zk is
  h number := g; r t;
  procedure q is begin h := f; raise e; exception when e then null; when zorg then null; end;
  procedure p(n in number, m out number) is begin
    m := h + r.a; r.b := 1; k := 3; n := 2; q; zk.q; zk.nope; p(1, 2); zk.p(1, 2); insert into nope values (1);
  end;
  function f return number is begin return zorg; end;
begin
  g := zorg3;
end;
/
show errors
create or replace package body zk is
  procedure q(a zorgtype) is begin null; end;
  procedure p(n in number, m out number) is v zorgtype; begin q(1); m := 1; end;
  function f return number is begin zorg; return 1; end;
end;
/
show errors
create or replace package body zk is
  h zorgtype;
  procedure p(n in number, m out number) is begin h := 1; m := later; end;
  function f return number is begin p(1, h); return 1; end;
begin
  null;
exception when zorg then null;
end;
/
show errors
create or replace package body zk is
  h number := f;
  procedure p(n in number, m out number) is begin m := later; end;
  function f return number is x number := n; begin return zk.g; end;
end;
/
show errors
create or replace package body zk is
  procedure p(n in number, m out number) is begin m := :x; end;
  function f return number is begin return :y; end;
end;
/
show errors
create or replace package body zk is
  procedure p(n in number, m out number) is begin select zz into m from dual; end;
  function f return number is begin return 1; end;
  v number;
end;
/
show errors
drop package zk;
create package body zk is procedure p is begin null; end; end;
/
show errors
drop package body zk;
