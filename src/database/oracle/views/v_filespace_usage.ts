import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { bytesToBlocks, parseSize } from './_fileSize';
import { datafileSpace } from '../storage/DatafileSpace';

const NO_FLAGS = 0;
const SCN_WRAP = 2 ** 32;

registerView({
  name: 'V$FILESPACE_USAGE',
  comment: 'Per-file space usage',
  query({ storage, instance }) {
    const used = new Map(datafileSpace(storage).map(space => [space.fileNo, space.usedBytes]));
    const scn = instance.getCheckpointScn();
    const usage = (tablespace: string, relativeFileNo: number, allocated: number, bytes: number, maxBytes: number): number[] => [
      storage.getTablespace(tablespace)?.number ?? 0, relativeFileNo,
      bytesToBlocks(allocated), bytesToBlocks(bytes), bytesToBlocks(maxBytes),
      scn % SCN_WRAP, Math.floor(scn / SCN_WRAP), scn, NO_FLAGS, 0,
    ];
    return queryResult(
      [
        col.num('TABLESPACE_ID'), col.num('RFNO'), col.num('ALLOCATED_SPACE'), col.num('FILE_SIZE'), col.num('FILE_MAXSIZE'),
        col.num('CHANGESCN_BASE'), col.num('CHANGESCN_WRAP'), col.num('CHANGESCN8'), col.num('FLAG'), col.num('CON_ID'),
      ],
      [
        ...storage.numberedDatafiles().map(({ fileNo, relativeFileNo, tablespace, entry }) =>
          usage(tablespace.name, relativeFileNo, used.get(fileNo) ?? 0, parseSize(entry.size), storage.datafileMaxBytes(entry))),
        ...storage.listTempfiles().map(file => usage(file.tablespace, file.fileNo, 0, file.sizeBytes, file.maxSizeBytes)),
      ],
    );
  },
});
