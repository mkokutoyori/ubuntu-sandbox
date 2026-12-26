import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import type { NativeServicesInUse } from '@/network/oracle-net/native/NativeChannel';
import { registerView } from './registry';
import { CLIENT_CHARACTER_SET_WITHOUT_NLS_LANG } from '../nls/ClientNls';

const SERVICE_RELEASE = 'Version 19.0.0.0.0 - Production';
const BEQUEATH_BANNERS = [
  `Oracle Bequeath NT Protocol Adapter for Linux: ${SERVICE_RELEASE}`,
  `Authentication service for Linux: ${SERVICE_RELEASE}`,
  `Encryption service for Linux: ${SERVICE_RELEASE}`,
  `Crypto-checksumming service for Linux: ${SERVICE_RELEASE}`,
];
const tcpBanners = (services: NativeServicesInUse | null | undefined, protocol: string | null): readonly string[] => [
  `${protocol === 'tcps' ? 'Authentication service' : 'TCP/IP NT Protocol Adapter'} for Linux: ${SERVICE_RELEASE}`,
  `Encryption service for Linux: ${SERVICE_RELEASE}`,
  ...(services?.encryption ? [`${services.encryption} Encryption service adapter for Linux: ${SERVICE_RELEASE}`] : []),
  `Crypto-checksumming service for Linux: ${SERVICE_RELEASE}`,
  ...(services?.integrity ? [`${services.integrity} Crypto-checksumming service adapter for Linux: ${SERVICE_RELEASE}`] : []),
];
const CLIENT_CONNECTION = 'Homogeneous';
const CLIENT_OCI_LIBRARY = 'Home-based';
const SQLPLUS_DRIVER = 'SQL*PLUS';
const CLIENT_LOBATTR = 'Client Temp Lob Rfc On';

registerView({
  name: 'V$SESSION_CONNECT_INFO',
  comment: 'Network/auth info per session',
  query({ catalog, instance }) {
    const sessions = catalog.getSecurityEngine()?.sessions.getAllSessions() ?? [];
    const liveBySid = new Map(instance.getLiveSessions().map(live => [live.sid, live]));
    const clientVersion = instance.getVersionBanner()[1].replace('Version ', '');
    return queryResult(
      [
        { name: 'SID', dataType: oracleNumber() },
        { name: 'SERIAL#', dataType: oracleNumber() },
        { name: 'AUTHENTICATION_TYPE', dataType: oracleVarchar2(26) },
        { name: 'OSUSER', dataType: oracleVarchar2(128) },
        { name: 'NETWORK_SERVICE_BANNER', dataType: oracleVarchar2(4000) },
        { name: 'CLIENT_CHARSET', dataType: oracleVarchar2(40) },
        { name: 'CLIENT_CONNECTION', dataType: oracleVarchar2(13) },
        { name: 'CLIENT_OCI_LIBRARY', dataType: oracleVarchar2(27) },
        { name: 'CLIENT_VERSION', dataType: oracleVarchar2(40) },
        { name: 'CLIENT_DRIVER', dataType: oracleVarchar2(30) },
        { name: 'CLIENT_LOBATTR', dataType: oracleVarchar2(23) },
        { name: 'CLIENT_REGID', dataType: oracleNumber() },
        { name: 'CON_ID', dataType: oracleNumber() },
      ],
      sessions.flatMap(s => {
        const live = liveBySid.get(s.sid);
        const banners = live?.transport === 'tcp' ? tcpBanners(live.networkServices, live.networkProtocol) : BEQUEATH_BANNERS;
        const driver = /^sqlplus/i.test(s.program) ? SQLPLUS_DRIVER : null;
        return banners.map(banner => [
          s.sid, s.serial, live?.authenticationType ?? 'DATABASE', s.osUser, banner,
          live?.clientCharacterSet ?? CLIENT_CHARACTER_SET_WITHOUT_NLS_LANG, CLIENT_CONNECTION, CLIENT_OCI_LIBRARY, clientVersion, driver,
          CLIENT_LOBATTR, 0, live?.containerId ?? 1,
        ]);
      }),
    );
  },
});
