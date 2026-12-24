import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_NETWORK_ACL_PRIVILEGES',
  comment: 'Principal/privilege entries on each network ACL',
  query({ instance }) {
    return queryResult(
      [
        col.str('ACL', 4000), col.str('ACLID', 16), col.str('PRINCIPAL', 128), col.str('PRIVILEGE', 128),
        col.str('IS_GRANT', 5), col.str('INVERT', 5), col.date('START_DATE'), col.date('END_DATE'), col.str('ACL_OWNER', 128),
      ],
      instance.networkAcls.getAssignedAcls().flatMap(acl => acl.entries.map(e => [
        acl.name, acl.id, e.principal, e.privilege, e.granted ? 'true' : 'false', 'false',
        e.startDate?.toISOString() ?? null, e.endDate?.toISOString() ?? null, acl.owner,
      ])),
    );
  },
});
