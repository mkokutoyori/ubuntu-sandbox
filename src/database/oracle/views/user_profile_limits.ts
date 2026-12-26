import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { displayedLimit } from './_profileLimit';

const EVERY_PROFILE_STARTS_FROM = 'DEFAULT';

const LIMIT_VIEWS = [
  { name: 'USER_PASSWORD_LIMITS', type: 'PASSWORD', width: 128, comment: 'Display password limits of the user' },
  { name: 'USER_RESOURCE_LIMITS', type: 'KERNEL', width: 40, comment: 'Display resource limit of the user' },
] as const;

for (const { name, type, width, comment } of LIMIT_VIEWS) {
  registerView({
    name,
    comment,
    query({ catalog, currentUser }) {
      const profiles = catalog.getSecurityEngine()?.profiles;
      const profile = catalog.getUser(currentUser)?.profile ?? EVERY_PROFILE_STARTS_FROM;
      const resources = (profiles?.getAllProfileRows() ?? []).filter(row => row.profile === EVERY_PROFILE_STARTS_FROM && row.resourceType === type);
      return queryResult(
        [col.str('RESOURCE_NAME', 32), col.str('LIMIT', width)],
        resources.map(({ resourceName }) => [resourceName, displayedLimit(resourceName, profiles!.resolveLimit(profile, resourceName))]),
      );
    },
  });
}
