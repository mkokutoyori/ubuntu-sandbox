import type { Equipment } from '@/network';
import type { LabWorkbench } from '../LabWorkbench';
import { ARCHIVELOG_SCRIPT, HEALTH_SCRIPT, SCHEMA_SCRIPT, SCRIPT_DIR, SEED_SCRIPT } from './oracleScripts';

export async function shipScripts(bench: LabWorkbench, db: Equipment): Promise<void> {
  await bench.shell(db, `sudo mkdir -p ${SCRIPT_DIR}`);
  await bench.writeFile(db, `${SCRIPT_DIR}/01_schema.sql`, SCHEMA_SCRIPT);
  await bench.writeFile(db, `${SCRIPT_DIR}/02_seed.sql`, SEED_SCRIPT);
  await bench.writeFile(db, `${SCRIPT_DIR}/03_archivelog.sql`, ARCHIVELOG_SCRIPT);
  await bench.writeFile(db, `${SCRIPT_DIR}/health.sql`, HEALTH_SCRIPT);
}

export async function loadShopSchema(bench: LabWorkbench, db: Equipment): Promise<void> {
  await bench.shell(
    db,
    `su - oracle -c "sqlplus -s / as sysdba @${SCRIPT_DIR}/01_schema.sql"`,
    `su - oracle -c "sqlplus -s / as sysdba @${SCRIPT_DIR}/02_seed.sql"`,
  );
}
