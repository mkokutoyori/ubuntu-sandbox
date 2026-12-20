/**
 * V$SESSION_CONTEXT — values set by every application context in each
 * session. Native to Oracle 10g+; populated by DBMS_SESSION.SET_CONTEXT
 * and the implicit USERENV namespace.
 *
 * The simulator surfaces the USERENV namespace from each live
 * OracleSession; user-defined namespaces (registered via
 * DBMS_SESSION.SET_CONTEXT) will show up alongside when they are
 * implemented. Every row carries (NAMESPACE, ATTRIBUTE, VALUE).
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const USERENV_ATTRS = [
  'SESSION_USER', 'CURRENT_USER', 'CURRENT_SCHEMA',
  'OS_USER', 'AUTHENTICATION_METHOD',
  'AUTHENTICATED_IDENTITY', 'IDENTIFICATION_TYPE',
  'PROXY_USER', 'ISDBA',
  'HOST', 'IP_ADDRESS', 'TERMINAL', 'NETWORK_PROTOCOL',
  'DB_NAME', 'DB_UNIQUE_NAME', 'DB_DOMAIN',
  'INSTANCE', 'INSTANCE_NAME', 'SERVICE_NAME',
  'SESSIONID', 'MODULE', 'ACTION', 'CLIENT_INFO', 'CLIENT_IDENTIFIER',
  'CON_NAME', 'CON_ID',
];

registerView({
  name: 'V$SESSION_CONTEXT',
  comment: 'Application contexts (USERENV) per session',
  query({ catalog, instance }) {
    const engine = catalog.getSecurityEngine();
    const sessions = engine?.sessions.getAllSessions() ?? [];
    const liveSessions = instance.getLiveSessions();
    const liveBySid = new Map<number, typeof liveSessions[number]>();
    for (const ls of liveSessions) liveBySid.set(ls.sid, ls);
    const rows: (string | number | null)[][] = [];
    for (const s of sessions) {
      const live = liveBySid.get(s.sid);
      if (!live) continue;
      for (const attr of USERENV_ATTRS) {
        const value = live.userenv(attr);
        if (value === null || value === undefined) continue;
        rows.push(['USERENV', attr, String(value), s.sid]);
      }
    }
    // User-defined contexts (set via DBMS_SESSION.SET_CONTEXT).
    for (const live of liveSessions) {
      for (const entry of live.listContextEntries()) {
        rows.push([entry.namespace, entry.attribute, entry.value, live.sid]);
      }
    }
    return queryResult(
      [
        col.str('NAMESPACE', 30),
        col.str('ATTRIBUTE', 128),
        col.str('VALUE', 4000),
        col.num('SID'),
      ],
      rows,
    );
  },
});
