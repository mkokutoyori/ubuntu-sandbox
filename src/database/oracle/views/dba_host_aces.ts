import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_HOST_ACES',
  comment: 'Flattened network ACL entries by host',
  query({ instance }) {
    return queryResult(
      [
        col.str('HOST', 1000), col.num('LOWER_PORT'), col.num('UPPER_PORT'), col.num('ACE_ORDER'),
        col.date('START_DATE'), col.date('END_DATE'), col.str('GRANT_TYPE', 5), col.str('INVERTED_PRINCIPAL', 3),
        col.str('PRINCIPAL', 128), col.str('PRINCIPAL_TYPE', 11), col.str('PRIVILEGE', 128),
        col.str('USE_DNS_PROXY', 3), col.str('PRIVATE_TARGET', 3),
      ],
      instance.networkAcls.getHostAces().map(a => [
        a.host, a.lowerPort, a.upperPort, a.aceOrder, a.entry.startDate?.toISOString() ?? null, a.entry.endDate?.toISOString() ?? null,
        a.entry.granted ? 'GRANT' : 'DENY', 'NO', a.entry.principal, 'DATABASE', a.entry.privilege.toUpperCase(), 'N/A', 'NO',
      ]),
    );
  },
});
