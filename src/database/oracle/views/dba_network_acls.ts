import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_NETWORK_ACLS',
  comment: 'Host/port to ACL bindings',
  query({ instance }) {
    const acls = instance.networkAcls;
    return queryResult(
      [col.str('HOST', 1000), col.num('LOWER_PORT'), col.num('UPPER_PORT'), col.str('ACL', 4000), col.str('ACLID', 16), col.str('ACL_OWNER', 128)],
      acls.getAssignments().map(a => {
        const acl = acls.getAcls().find(x => x.name === a.aclName);
        return [a.host, a.lowerPort, a.upperPort, a.aclName, acl?.id ?? '', acl?.owner ?? 'SYS'];
      }),
    );
  },
});

registerView({
  name: 'DBA_HOST_ACLS',
  comment: 'Host/port to ACL bindings with DNS proxy and private target flags',
  query({ instance }) {
    const acls = instance.networkAcls;
    return queryResult(
      [col.str('HOST', 1000), col.num('LOWER_PORT'), col.num('UPPER_PORT'), col.str('ACL', 4000), col.str('ACLID', 16), col.str('ACL_OWNER', 128), col.str('USE_DNS_PROXY', 3), col.str('PRIVATE_TARGET', 3)],
      acls.getAssignments().map(a => {
        const acl = acls.getAcls().find(x => x.name === a.aclName);
        return [a.host, a.lowerPort, a.upperPort, a.aclName, acl?.id ?? '', acl?.owner ?? 'SYS', 'N/A', 'NO'];
      }),
    );
  },
});
