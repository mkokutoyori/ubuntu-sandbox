import { registerView } from './registry';
import { buildVParameterList } from './v_parameter2';

registerView({
  name: 'V$SYSTEM_PARAMETER2',
  comment: 'System list-valued parameters',
  query({ instance }) {
    return buildVParameterList(instance, new Map(), true);
  },
});
