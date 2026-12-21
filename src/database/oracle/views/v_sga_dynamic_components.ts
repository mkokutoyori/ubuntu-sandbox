import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DYNAMIC_COMPONENT_COLUMNS, dynamicComponentRow } from './_sgaComponents';

registerView({
  name: 'V$SGA_DYNAMIC_COMPONENTS',
  comment: 'Dynamically-resizable SGA components',
  query({ instance }) {
    const sga = instance.sga;
    return queryResult(DYNAMIC_COMPONENT_COLUMNS, sga.componentStates().map(component => dynamicComponentRow(component, sga.granuleSize)));
  },
});
