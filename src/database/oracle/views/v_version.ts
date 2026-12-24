/**
 * V$VERSION — Oracle version banner. Sourced from the live instance.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'V$VERSION',
  comment: 'Oracle version information',
  query({ instance }) {
    const [banner, version] = instance.getVersionBanner();
    return queryResult(
      [
        { name: 'BANNER', dataType: oracleVarchar2(80) },
        { name: 'BANNER_FULL', dataType: oracleVarchar2(160) },
        { name: 'BANNER_LEGACY', dataType: oracleVarchar2(80) },
        { name: 'CON_ID', dataType: oracleNumber() },
      ],
      [[banner, `${banner}\n${version}`, banner, 0]],
    );
  },
});
