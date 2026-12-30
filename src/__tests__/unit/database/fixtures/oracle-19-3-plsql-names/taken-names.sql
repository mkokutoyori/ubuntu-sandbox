set lines 200
create procedure zpr is begin null; end;
/
create procedure zpr is begin null; end;
/
create function zpr return number is begin return 1; end;
/
create package zpr is x number; end;
/
drop procedure zpr;
create package zpg is x number; end;
/
create procedure zpg is begin null; end;
/
create package sys.zpg is x number; end;
/
create package body zpg is y number; end;
/
create package body zpg is y number; end;
/
create or replace package body zpg is y number; end;
/
create table zpg(a number);
drop package zpg;
