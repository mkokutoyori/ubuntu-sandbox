set tab off
prompt ## quoted
desc "DUAL"
desc "SYS".dual
desc "A.B"
prompt ## malformed
desc
desc a.b.c
desc .dual
desc sys..dual
desc sys . dual
desc dual.
prompt ## plain
desc sys.dual
desc nosuch66
desc sys.nosuch66
exit
