export const ORACLE_HOME_PROGRAMS: Readonly<Record<string, number>> = {
  sqlplus: 0o755,
  rman: 0o751,
  lsnrctl: 0o751,
  tnslsnr: 0o751,
  tnsping: 0o751,
  expdp: 0o751,
  impdp: 0o751,
  sqlldr: 0o751,
  orapwd: 0o751,
  adrci: 0o751,
  dgmgrl: 0o751,
  dbca: 0o750,
  oerr: 0o755,
  dbv: 0o751,
};

export const ORACLE_PATCHING_PROGRAMS: Readonly<Record<string, number>> = {
  opatch: 0o750,
  datapatch: 0o750,
};
