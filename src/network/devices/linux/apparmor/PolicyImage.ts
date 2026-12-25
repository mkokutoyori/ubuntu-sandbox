import type { PackagedFile } from '../netfilter/NetfilterPersistentPackageFiles';
import { POLICY_FILES } from './PolicyFiles';
import { POLICY_DIRECTORY } from './PolicyStore';

const CONFIGURATION_FILE_MODE = 0o644;

export const APPARMOR_IMAGE_FILES: readonly PackagedFile[] = POLICY_FILES.map(({ path, content }) => ({ path, content, mode: CONFIGURATION_FILE_MODE }));

export const APPARMOR_IMAGE_DIRECTORIES: readonly string[] = [`${POLICY_DIRECTORY}/disable`, `${POLICY_DIRECTORY}/force-complain`, '/var/cache/apparmor'];

export const DISABLED_POLICY_LINK = { path: `${POLICY_DIRECTORY}/disable/usr.sbin.rsyslogd`, target: `${POLICY_DIRECTORY}/usr.sbin.rsyslogd` };

export function policyFilesOf(packageName: string): readonly string[] {
  return POLICY_FILES.filter((file) => file.package === packageName).map(({ path }) => path);
}
