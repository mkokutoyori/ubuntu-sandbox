import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { renderDateFormat } from '../functions/dateFormatModel';
import { RELEASE_UPDATE } from '../patching/HomeInventory';
import { registerView } from './registry';

const RELEASE = '19.0.0.0.0';

const COMPONENTS: readonly (readonly [id: string, name: string, schema: string, procedure: string, otherSchemas: string | null])[] = [
  ['CATALOG', 'Oracle Database Catalog Views', 'SYS', 'DBMS_REGISTRY_SYS.VALIDATE_CATALOG', null],
  ['CATPROC', 'Oracle Database Packages and Types', 'SYS', 'DBMS_REGISTRY_SYS.VALIDATE_CATPROC',
    'APPQOSSYS,AUDSYS,DBSFWUSER,DBSNMP,DIP,GGSYS,GSMADMIN_INTERNAL,GSMCATUSER,GSMROOTUSER,GSMUSER,ORACLE_OCM,OUTLN,REMOTE_SCHEDULER_AGENT,SYS$UMF,SYSBACKUP,SYSDG,SYSKM,SYSRAC,SYSTEM'],
  ['RAC', 'Oracle Real Application Clusters', 'SYS', 'DBMS_CLUSTDB.VALIDATE', null],
  ['JAVAVM', 'JServer JAVA Virtual Machine', 'SYS', 'INITJVMAUX.VALIDATE_JAVAVM', 'OJVMSYS'],
  ['XML', 'Oracle XDK', 'SYS', 'XMLVALIDATE', null],
  ['CATJAVA', 'Oracle Database Java Packages', 'SYS', 'DBMS_REGISTRY_SYS.VALIDATE_CATJAVA', null],
  ['APS', 'OLAP Analytic Workspace', 'SYS', 'APS_VALIDATE', null],
  ['XDB', 'Oracle XML Database', 'XDB', 'DBMS_REGXDB.VALIDATEXDB', 'ANONYMOUS,XS$NULL'],
  ['OWM', 'Oracle Workspace Manager', 'WMSYS', 'VALIDATE_OWM', null],
  ['CONTEXT', 'Oracle Text', 'CTXSYS', 'VALIDATE_CONTEXT', null],
  ['ORDIM', 'Oracle Multimedia', 'ORDSYS', 'VALIDATE_ORDIM', 'MDSYS,ORDDATA,ORDPLUGINS,SI_INFORMTN_SCHEMA'],
  ['SDO', 'Spatial', 'MDSYS', 'VALIDATE_SDO', 'MDDATA,MDSYS'],
  ['XOQ', 'Oracle OLAP API', 'OLAPSYS', 'XOQ_VALIDATE', null],
  ['OLS', 'Oracle Label Security', 'LBACSYS', 'VALIDATE_OLS', null],
  ['DV', 'Oracle Database Vault', 'DVSYS', 'VALIDATE_DV', 'DVF'],
];

registerView({
  name: 'DBA_REGISTRY',
  comment: 'Installed database components',
  query({ instance }) {
    const modified = renderDateFormat(instance.createdAt, 'DD-MON-YYYY HH24:MI:SS');
    return queryResult(
      [
        col.str('COMP_ID', 30), col.str('COMP_NAME', 255), col.str('VERSION', 30), col.str('VERSION_FULL', 30), col.str('STATUS', 11),
        col.str('MODIFIED', 20), col.str('NAMESPACE', 30), col.str('CONTROL', 128), col.str('SCHEMA', 128), col.str('PROCEDURE', 128),
        col.str('STARTUP', 8), col.str('PARENT_ID', 30), col.str('OTHER_SCHEMAS', 4000),
      ],
      COMPONENTS.map(([id, name, schema, procedure, others]) => [
        id, name, RELEASE, RELEASE_UPDATE.version, id === 'RAC' ? 'OPTION OFF' : 'VALID', modified, 'SERVER', 'SYS', schema, procedure, null, null, others,
      ]),
    );
  },
});
