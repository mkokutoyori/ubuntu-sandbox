import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';

export const PROJECT_NAME = 'RMAN de zero a heros - Le Refuge';

export const BOOK_CLOCK_ORIGIN_MS = Date.UTC(2026, 11, 21, 17, 8, 0);

export const LAN_PREFIX = 24;
export const LAN_NETWORK = '192.168.50.0';

export interface RefugeHost {
  readonly device: string;
  readonly hostname: string;
  readonly address: string;
}

export const HOSTS = {
  oracle: { device: 'SRV-ORA', hostname: 'srv-ora', address: '192.168.50.10' },
  backup: { device: 'SRV-SAUV', hostname: 'srv-sauv', address: '192.168.50.20' },
  standby: { device: 'SRV-SECOURS', hostname: 'srv-secours', address: '192.168.50.30' },
  admin: { device: 'PC-ADMIN', hostname: 'pc-admin', address: '192.168.50.100' },
} as const satisfies Record<string, RefugeHost>;

export const SWITCH_NAME = 'SW-REFUGE';

export const SCRIPT_DIR = '/home/oracle/scripts';

export const REFUGE = {
  user: 'refuge',
  password: 'Refuge#2026',
  tablespace: 'refuge_data',
  datafile: `${ORACLE_CONFIG.ORADATA}/refuge01.dbf`,
} as const;

export const BACKUP_EXPORT = '/srv/sauvegardes';
export const BACKUP_MOUNT = '/sauvegardes';
