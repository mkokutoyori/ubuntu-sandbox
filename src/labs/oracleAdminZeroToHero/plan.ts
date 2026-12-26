import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';

export const PROJECT_NAME = 'Oracle de zero a heros - Hotel des Trois Sapins';

export const BOOK_CLOCK_ORIGIN_MS = Date.UTC(2026, 11, 28, 8, 5, 0);

export const LAN_PREFIX = 24;

export interface HotelHost {
  readonly device: string;
  readonly hostname: string;
  readonly address: string;
}

export const HOSTS = {
  oracle: { device: 'SRV-ORA', hostname: 'srv-ora', address: '192.168.60.10' },
  application: { device: 'SRV-APPLI', hostname: 'srv-appli', address: '192.168.60.20' },
  vault: { device: 'SRV-COFFRE', hostname: 'srv-coffre', address: '192.168.60.30' },
  visitor: { device: 'PC-VISITEUR', hostname: 'pc-visiteur', address: '192.168.60.66' },
  admin: { device: 'PC-ADMIN', hostname: 'pc-admin', address: '192.168.60.100' },
} as const satisfies Record<string, HotelHost>;

export const SWITCH_NAME = 'SW-HOTEL';

export const SCRIPT_DIR = '/home/oracle/scripts';
export const ALERT_LOG = '/u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log';
export const APPLICATION_SCRIPT = '/opt/reservations/arrivees.sh';

export const HOTEL = {
  user: 'hotel',
  password: 'hotel',
  tablespace: 'hotel_data',
  datafile: `${ORACLE_CONFIG.ORADATA}/hotel01.dbf`,
} as const;

export const STARTING_LAB = '00-hotel.json';
export const chapterLab = (chapter: number): string => `chapitre-${String(chapter).padStart(2, '0')}.json`;
export const LAB_DEVICES = [...Object.values(HOSTS).map((host) => host.device), SWITCH_NAME];
