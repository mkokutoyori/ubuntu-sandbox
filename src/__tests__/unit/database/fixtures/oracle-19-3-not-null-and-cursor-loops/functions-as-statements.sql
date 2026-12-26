set lines 160 serveroutput on
begin upper('a'); end;
/
begin null; to_char(1); end;
/
begin count(1); end;
/
begin decode(1,2,3); end;
/
begin nvl(1,2); end;
/
begin sysdate; end;
/
begin user; end;
/
begin sys_guid; end;
/
begin zork(1); end;
/
begin max(1); end;
/
begin userenv('SID'); end;
/
begin commit; sqlerrm; end;
/
