import { word, type FortiAttributeSpec, type FortiTableSpec } from './types';

export const SYSTEM_SFLOW: FortiTableSpec = {
  path: ['system', 'sflow'],
  kind: 'object',
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 499.5,
  help: 'Configure sFlow.',
  attributes: [] as FortiAttributeSpec[],
};

export const SYSTEM_SPEED_TEST_SERVER: FortiTableSpec = {
  path: ['system', 'speed-test-server'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'both',
  accessGroup: 'sysgrp',
  renderOrder: 499.51,
  help: 'Configure speed test server list.',
  attributes: [{ ...word('name', 'Speed test server name.'), readOnly: true }],
  keyRejects: key => ({ lines: ['This table is internally maintained, not editable by user', `node_check_object fail! for name ${key}`], code: -61 }),
};

export const ABSENT_MGMT_SPECS: readonly FortiTableSpec[] = [SYSTEM_SFLOW, SYSTEM_SPEED_TEST_SERVER];
