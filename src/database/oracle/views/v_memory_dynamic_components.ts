import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DYNAMIC_COMPONENT_COLUMNS, dynamicComponentRow, staticMemoryRow } from './_sgaComponents';
import { parseSize } from './_fileSize';
import { effectiveParameterValues } from './_params';

const SGA_TARGET_FOLLOWS = 'unified pga pool';
const PGA_TARGET_PRECEDES = 'ASM Buffer Cache';

registerView({
  name: 'V$MEMORY_DYNAMIC_COMPONENTS',
  comment: 'Automatic memory management components',
  query({ instance }) {
    const sga = instance.sga;
    const pgaTarget = parseSize(effectiveParameterValues(instance).get('pga_aggregate_target'));
    const rows = sga.componentStates().flatMap(component => [
      ...(component.name === PGA_TARGET_PRECEDES ? [staticMemoryRow('PGA Target', pgaTarget, sga.granuleSize)] : []),
      dynamicComponentRow(component, sga.granuleSize),
      ...(component.name === SGA_TARGET_FOLLOWS ? [staticMemoryRow('SGA Target', sga.targetSize, sga.granuleSize)] : []),
    ]);
    return queryResult(DYNAMIC_COMPONENT_COLUMNS, rows);
  },
});
