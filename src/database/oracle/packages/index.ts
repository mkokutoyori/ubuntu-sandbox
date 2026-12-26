/**
 * Built-in PL/SQL package registration. Importing this module
 * triggers every package's static `register()`, populating the shared
 * `builtinPackageRegistry`. The OracleDatabase imports this file at
 * construction so every fresh instance speaks the full surface.
 */

import { DbmsApplicationInfo } from './DbmsApplicationInfo';
import { DbmsSession } from './DbmsSession';
import { DbmsWorkloadRepository } from './DbmsWorkloadRepository';
import { DbmsResourceManager } from './DbmsResourceManager';
import { DbmsResourceManagerPrivs } from './DbmsResourceManagerPrivs';
import { DbmsStats } from './DbmsStats';
import { DbmsScheduler } from './DbmsScheduler';
import { DbmsCrypto } from './DbmsCrypto';
import { DbmsMview } from './DbmsMview';
import { DbmsAuditMgmt } from './DbmsAuditMgmt';
import { DbmsFga } from './DbmsFga';
import { DbmsRls } from './DbmsRls';
import { DbmsRedact } from './DbmsRedact';
import { DbmsNetworkAclAdmin } from './DbmsNetworkAclAdmin';
import { DbmsPrivilegeCapture } from './DbmsPrivilegeCapture';
import { DbmsErrlog } from './DbmsErrlog';
import { DbmsService } from './DbmsService';
import { DbmsDatapumpUtl } from './DbmsDatapumpUtl';
import { DbmsMetadata } from './DbmsMetadata';
import { DbmsUtility } from './DbmsUtility';

DbmsApplicationInfo.register();
DbmsSession.register();
DbmsMetadata.register();
DbmsUtility.register();
DbmsWorkloadRepository.register();
DbmsResourceManager.register();
DbmsResourceManagerPrivs.register();
DbmsStats.register();
DbmsScheduler.register();
DbmsCrypto.register();
DbmsMview.register();
DbmsAuditMgmt.register();
DbmsFga.register();
DbmsRls.register();
DbmsRedact.register();
DbmsNetworkAclAdmin.register();
DbmsPrivilegeCapture.register();
DbmsErrlog.register();
DbmsService.register();
DbmsDatapumpUtl.register();

export { builtinPackageRegistry, PackageRegistry } from './PackageRegistry';
export type { IPackageRoutine, PackageCallContext } from './PackageRegistry';
export { DbmsApplicationInfo, DbmsSession, DbmsWorkloadRepository, DbmsResourceManager, DbmsStats, DbmsScheduler, DbmsCrypto, DbmsMview, DbmsAuditMgmt, DbmsFga, DbmsRls, DbmsRedact, DbmsNetworkAclAdmin, DbmsPrivilegeCapture, DbmsErrlog };
