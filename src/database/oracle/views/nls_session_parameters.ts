/**
 * NLS_SESSION_PARAMETERS — session-level NLS parameters.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { NLS_SESSION_PARAMETER_ORDER, NlsSettings } from '../nls/NlsSettings';

registerView({
  name: 'NLS_SESSION_PARAMETERS',
  comment: 'Session-level NLS parameters',
  query({ sessionNls }) {
    const settings = sessionNls ?? new NlsSettings();
    return queryResult(
      [col.str('PARAMETER', 30), col.str('VALUE', 64)],
      NLS_SESSION_PARAMETER_ORDER.map(name => [name, settings.get(name)])
    );
  },
});
