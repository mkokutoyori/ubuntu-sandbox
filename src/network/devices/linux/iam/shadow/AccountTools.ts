import type { ShadowTool } from './ShadowToolKit';
import { gpasswdTool } from './GpasswdTool';
import { groupaddTool, groupdelTool, groupmodTool } from './GroupTools';
import { useraddTool } from './UseraddTool';
import { userdelTool } from './UserdelTool';
import { usermodTool } from './UsermodTool';

export type AccountToolName = 'useradd' | 'usermod' | 'userdel' | 'groupadd' | 'groupmod' | 'groupdel' | 'gpasswd';

export const ACCOUNT_TOOLS: Readonly<Record<AccountToolName, ShadowTool>> = {
  useradd: useraddTool, usermod: usermodTool, userdel: userdelTool,
  groupadd: groupaddTool, groupmod: groupmodTool, groupdel: groupdelTool, gpasswd: gpasswdTool,
};
