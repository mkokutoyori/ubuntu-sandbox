import { printableByte } from './TcpdumpHex';
import { DOS_ERRORS, HARD_ERRORS, NT_ERRORS, SERVER_ERRORS, type SmbErrorEntry } from './TcpdumpSmbTables';
import { Truncated } from './TcpdumpTruncated';

export class SmbState {
  depth = 0;
  stringlen = 0;
  stringlenIsSet = false;
  trans2Function: Trans2Function = TRANS2_FUNCTIONS[0];
  trans2Level = 0;
}

export interface SmbContext {
  readonly verbose: number;
  readonly state: SmbState;
}

class LocalTruncation extends Error {}

interface SmbFunction {
  readonly id: number;
  readonly name: string;
  readonly chain: boolean;
  readonly req1: string | null;
  readonly req2: string | null;
  readonly rep1: string | null;
  readonly rep2: string | null;
  readonly fn: string | null;
}

interface Trans2Function {
  readonly id: number;
  readonly name: string;
  readonly req1: string | null;
  readonly req2: string | null;
  readonly rep1: string | null;
  readonly rep2: string | null;
  readonly fn: string | null;
}

const FILE_ATTRIBUTES = 'READONLY|HIDDEN|SYSTEM|VOLUME|DIR|ARCHIVE|';
const SMB_HEADER = '[P4]SMB Command   =  [B]\nError class   =  [BP1]\nError code    =  [u]\nFlags1        =  [B]\nFlags2        =  [B][P13]\nTree ID       =  [u]\nProc ID       =  [u]\nUID           =  [u]\nMID           =  [u]\nWord Count    =  [b]\n';
const MAX_UNISTR_SIZE = 1000;
const MAILSLOT_BROWSE = '\\MAILSLOT\\BROWSE';
const PIPE_LANMAN = '\\PIPE\\LANMAN';
const SMB_MAGIC = [0xff, 0x53, 0x4d, 0x42];

const TRANS2_FUNCTIONS: readonly Trans2Function[] = [
  { id: 0, name: 'TRANSACT2_OPEN', req1: 'Flags2=[w]\nMode=[w]\nSearchAttrib=[A]\nAttrib=[A]\nTime=[T2]\nOFun=[w]\nSize=[U]\nRes=([w, w, w, w, w])\nPath=[S]', req2: null, rep1: 'Handle=[u]\nAttrib=[A]\nTime=[T2]\nSize=[U]\nAccess=[w]\nType=[w]\nState=[w]\nAction=[w]\nInode=[W]\nOffErr=[u]\n|EALength=[u]\n', rep2: null, fn: null },
  { id: 1, name: 'TRANSACT2_FINDFIRST', req1: null, req2: null, rep1: null, rep2: null, fn: 'findfirst' },
  { id: 2, name: 'TRANSACT2_FINDNEXT', req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 3, name: 'TRANSACT2_QFSINFO', req1: null, req2: null, rep1: null, rep2: null, fn: 'qfsinfo' },
  { id: 4, name: 'TRANSACT2_SETFSINFO', req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 5, name: 'TRANSACT2_QPATHINFO', req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 6, name: 'TRANSACT2_SETPATHINFO', req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 7, name: 'TRANSACT2_QFILEINFO', req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 8, name: 'TRANSACT2_SETFILEINFO', req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 9, name: 'TRANSACT2_FSCTL', req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 10, name: 'TRANSACT2_IOCTL', req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 11, name: 'TRANSACT2_FINDNOTIFYFIRST', req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 12, name: 'TRANSACT2_FINDNOTIFYNEXT', req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 13, name: 'TRANSACT2_MKDIR', req1: null, req2: null, rep1: null, rep2: null, fn: null },
];

const SMB_FUNCTIONS: readonly SmbFunction[] = [
  { id: -1, name: "SMBunknown", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 112, name: "SMBtcon", chain: false, req1: null, req2: "Path=[Z]\nPassword=[Z]\nDevice=[Z]\n", rep1: "MaxXmit=[u]\nTreeId=[u]\n", rep2: null, fn: null },
  { id: 113, name: "SMBtdis", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 17, name: "SMBexit", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 39, name: "SMBioctl", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 43, name: "SMBecho", chain: false, req1: "ReverbCount=[u]\n", req2: null, rep1: "SequenceNum=[u]\n", rep2: null, fn: null },
  { id: 116, name: "SMBulogoffX", chain: true, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 8, name: "SMBgetatr", chain: false, req1: null, req2: "Path=[Z]\n", rep1: "Attribute=[A]\nTime=[T2]Size=[U]\nRes=([w,w,w,w,w])\n", rep2: null, fn: null },
  { id: 9, name: "SMBsetatr", chain: false, req1: "Attribute=[A]\nTime=[T2]Res=([w,w,w,w,w])\n", req2: "Path=[Z]\n", rep1: null, rep2: null, fn: null },
  { id: 16, name: "SMBchkpth", chain: false, req1: null, req2: "Path=[Z]\n", rep1: null, rep2: null, fn: null },
  { id: 129, name: "SMBsearch", chain: false, req1: "Count=[u]\nAttrib=[A]\n", req2: "Path=[Z]\nBlkType=[B]\nBlkLen=[u]\n|Res1=[B]\nMask=[s11]\nSrv1=[B]\nDirIndex=[u]\nSrv2=[w]\nRes2=[W]\n", rep1: "Count=[u]\n", rep2: "BlkType=[B]\nBlkLen=[u]\n*\nRes1=[B]\nMask=[s11]\nSrv1=[B]\nDirIndex=[u]\nSrv2=[w]\nRes2=[W]\nAttrib=[a]\nTime=[T1]Size=[U]\nName=[s13]\n", fn: null },
  { id: 2, name: "SMBopen", chain: false, req1: "Mode=[w]\nAttribute=[A]\n", req2: "Path=[Z]\n", rep1: "Handle=[u]\nOAttrib=[A]\nTime=[T2]Size=[U]\nAccess=[w]\n", rep2: null, fn: null },
  { id: 3, name: "SMBcreate", chain: false, req1: "Attrib=[A]\nTime=[T2]", req2: "Path=[Z]\n", rep1: "Handle=[u]\n", rep2: null, fn: null },
  { id: 15, name: "SMBmknew", chain: false, req1: "Attrib=[A]\nTime=[T2]", req2: "Path=[Z]\n", rep1: "Handle=[u]\n", rep2: null, fn: null },
  { id: 6, name: "SMBunlink", chain: false, req1: "Attrib=[A]\n", req2: "Path=[Z]\n", rep1: null, rep2: null, fn: null },
  { id: 10, name: "SMBread", chain: false, req1: "Handle=[u]\nByteCount=[u]\nOffset=[D]\nCountLeft=[u]\n", req2: null, rep1: "Count=[u]\nRes=([w,w,w,w])\n", rep2: null, fn: null },
  { id: 11, name: "SMBwrite", chain: false, req1: "Handle=[u]\nByteCount=[u]\nOffset=[D]\nCountLeft=[u]\n", req2: null, rep1: "Count=[u]\n", rep2: null, fn: null },
  { id: 4, name: "SMBclose", chain: false, req1: "Handle=[u]\nTime=[T2]", req2: null, rep1: null, rep2: null, fn: null },
  { id: 0, name: "SMBmkdir", chain: false, req1: null, req2: "Path=[Z]\n", rep1: null, rep2: null, fn: null },
  { id: 1, name: "SMBrmdir", chain: false, req1: null, req2: "Path=[Z]\n", rep1: null, rep2: null, fn: null },
  { id: 128, name: "SMBdskattr", chain: false, req1: null, req2: null, rep1: "TotalUnits=[u]\nBlocksPerUnit=[u]\nBlockSize=[u]\nFreeUnits=[u]\nMedia=[w]\n", rep2: null, fn: null },
  { id: 7, name: "SMBmv", chain: false, req1: "Attrib=[A]\n", req2: "OldPath=[Z]\nNewPath=[Z]\n", rep1: null, rep2: null, fn: null },
  { id: -1, name: "SMBsetdir", chain: false, req1: null, req2: "Path=[Z]\n", rep1: null, rep2: null, fn: null },
  { id: 18, name: "SMBlseek", chain: false, req1: "Handle=[u]\nMode=[w]\nOffset=[D]\n", req2: "Offset=[D]\n", rep1: null, rep2: null, fn: null },
  { id: 5, name: "SMBflush", chain: false, req1: "Handle=[u]\n", req2: null, rep1: null, rep2: null, fn: null },
  { id: 192, name: "SMBsplopen", chain: false, req1: "SetupLen=[u]\nMode=[w]\n", req2: "Ident=[Z]\n", rep1: "Handle=[u]\n", rep2: null, fn: null },
  { id: 194, name: "SMBsplclose", chain: false, req1: "Handle=[u]\n", req2: null, rep1: null, rep2: null, fn: null },
  { id: 195, name: "SMBsplretq", chain: false, req1: "MaxCount=[u]\nStartIndex=[u]\n", req2: null, rep1: "Count=[u]\nIndex=[u]\n", rep2: "*Time=[T2]Status=[B]\nJobID=[u]\nSize=[U]\nRes=[B]Name=[s16]\n", fn: null },
  { id: 193, name: "SMBsplwr", chain: false, req1: "Handle=[u]\n", req2: null, rep1: null, rep2: null, fn: null },
  { id: 12, name: "SMBlock", chain: false, req1: "Handle=[u]\nCount=[U]\nOffset=[D]\n", req2: null, rep1: null, rep2: null, fn: null },
  { id: 13, name: "SMBunlock", chain: false, req1: "Handle=[u]\nCount=[U]\nOffset=[D]\n", req2: null, rep1: null, rep2: null, fn: null },
  { id: 26, name: "SMBreadbraw", chain: false, req1: "Handle=[u]\nOffset=[D]\nMaxCount=[u]\nMinCount=[u]\nTimeOut=[D]\nRes=[u]\n", req2: null, rep1: null, rep2: null, fn: null },
  { id: 29, name: "SMBwritebraw", chain: false, req1: "Handle=[u]\nTotalCount=[u]\nRes=[w]\nOffset=[D]\nTimeOut=[D]\nWMode=[w]\nRes2=[W]\n|DataSize=[u]\nDataOff=[u]\n", req2: null, rep1: "WriteRawAck", rep2: null, fn: null },
  { id: 32, name: "SMBwritec", chain: false, req1: null, req2: null, rep1: "Count=[u]\n", rep2: null, fn: null },
  { id: 44, name: "SMBwriteclose", chain: false, req1: "Handle=[u]\nCount=[u]\nOffset=[D]\nTime=[T2]Res=([w,w,w,w,w,w])", req2: null, rep1: "Count=[u]\n", rep2: null, fn: null },
  { id: 19, name: "SMBlockread", chain: false, req1: "Handle=[u]\nByteCount=[u]\nOffset=[D]\nCountLeft=[u]\n", req2: null, rep1: "Count=[u]\nRes=([w,w,w,w])\n", rep2: null, fn: null },
  { id: 20, name: "SMBwriteunlock", chain: false, req1: "Handle=[u]\nByteCount=[u]\nOffset=[D]\nCountLeft=[u]\n", req2: null, rep1: "Count=[u]\n", rep2: null, fn: null },
  { id: 27, name: "SMBreadBmpx", chain: false, req1: "Handle=[u]\nOffset=[D]\nMaxCount=[u]\nMinCount=[u]\nTimeOut=[D]\nRes=[w]\n", req2: null, rep1: "Offset=[D]\nTotCount=[u]\nRemaining=[u]\nRes=([w,w])\nDataSize=[u]\nDataOff=[u]\n", rep2: null, fn: null },
  { id: 30, name: "SMBwriteBmpx", chain: false, req1: "Handle=[u]\nTotCount=[u]\nRes=[w]\nOffset=[D]\nTimeOut=[D]\nWMode=[w]\nRes2=[W]\nDataSize=[u]\nDataOff=[u]\n", req2: null, rep1: "Remaining=[u]\n", rep2: null, fn: null },
  { id: 31, name: "SMBwriteBs", chain: false, req1: "Handle=[u]\nTotCount=[u]\nOffset=[D]\nRes=[W]\nDataSize=[u]\nDataOff=[u]\n", req2: null, rep1: "Count=[u]\n", rep2: null, fn: null },
  { id: 34, name: "SMBsetattrE", chain: false, req1: "Handle=[u]\nCreationTime=[T2]AccessTime=[T2]ModifyTime=[T2]", req2: null, rep1: null, rep2: null, fn: null },
  { id: 35, name: "SMBgetattrE", chain: false, req1: "Handle=[u]\n", req2: null, rep1: "CreationTime=[T2]AccessTime=[T2]ModifyTime=[T2]Size=[U]\nAllocSize=[U]\nAttribute=[A]\n", rep2: null, fn: null },
  { id: 38, name: "SMBtranss", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 40, name: "SMBioctls", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 41, name: "SMBcopy", chain: false, req1: "TreeID2=[u]\nOFun=[w]\nFlags=[w]\n", req2: "Path=[S]\nNewPath=[S]\n", rep1: "CopyCount=[u]\n", rep2: "|ErrStr=[S]\n", fn: null },
  { id: 42, name: "SMBmove", chain: false, req1: "TreeID2=[u]\nOFun=[w]\nFlags=[w]\n", req2: "Path=[S]\nNewPath=[S]\n", rep1: "MoveCount=[u]\n", rep2: "|ErrStr=[S]\n", fn: null },
  { id: 45, name: "SMBopenX", chain: true, req1: "Com2=[w]\nOff2=[u]\nFlags=[w]\nMode=[w]\nSearchAttrib=[A]\nAttrib=[A]\nTime=[T2]OFun=[w]\nSize=[U]\nTimeOut=[D]\nRes=[W]\n", req2: "Path=[S]\n", rep1: "Com2=[w]\nOff2=[u]\nHandle=[u]\nAttrib=[A]\nTime=[T2]Size=[U]\nAccess=[w]\nType=[w]\nState=[w]\nAction=[w]\nFileID=[W]\nRes=[w]\n", rep2: null, fn: null },
  { id: 46, name: "SMBreadX", chain: true, req1: "Com2=[w]\nOff2=[u]\nHandle=[u]\nOffset=[D]\nMaxCount=[u]\nMinCount=[u]\nTimeOut=[D]\nCountLeft=[u]\n", req2: null, rep1: "Com2=[w]\nOff2=[u]\nRemaining=[u]\nRes=[W]\nDataSize=[u]\nDataOff=[u]\nRes=([w,w,w,w])\n", rep2: null, fn: null },
  { id: 47, name: "SMBwriteX", chain: true, req1: "Com2=[w]\nOff2=[u]\nHandle=[u]\nOffset=[D]\nTimeOut=[D]\nWMode=[w]\nCountLeft=[u]\nRes=[w]\nDataSize=[u]\nDataOff=[u]\n", req2: null, rep1: "Com2=[w]\nOff2=[u]\nCount=[u]\nRemaining=[u]\nRes=[W]\n", rep2: null, fn: null },
  { id: 130, name: "SMBffirst", chain: false, req1: "Count=[u]\nAttrib=[A]\n", req2: "Path=[Z]\nBlkType=[B]\nBlkLen=[u]\n|Res1=[B]\nMask=[s11]\nSrv1=[B]\nDirIndex=[u]\nSrv2=[w]\n", rep1: "Count=[u]\n", rep2: "BlkType=[B]\nBlkLen=[u]\n*\nRes1=[B]\nMask=[s11]\nSrv1=[B]\nDirIndex=[u]\nSrv2=[w]\nRes2=[W]\nAttrib=[a]\nTime=[T1]Size=[U]\nName=[s13]\n", fn: null },
  { id: 131, name: "SMBfunique", chain: false, req1: "Count=[u]\nAttrib=[A]\n", req2: "Path=[Z]\nBlkType=[B]\nBlkLen=[u]\n|Res1=[B]\nMask=[s11]\nSrv1=[B]\nDirIndex=[u]\nSrv2=[w]\n", rep1: "Count=[u]\n", rep2: "BlkType=[B]\nBlkLen=[u]\n*\nRes1=[B]\nMask=[s11]\nSrv1=[B]\nDirIndex=[u]\nSrv2=[w]\nRes2=[W]\nAttrib=[a]\nTime=[T1]Size=[U]\nName=[s13]\n", fn: null },
  { id: 132, name: "SMBfclose", chain: false, req1: "Count=[u]\nAttrib=[A]\n", req2: "Path=[Z]\nBlkType=[B]\nBlkLen=[u]\n|Res1=[B]\nMask=[s11]\nSrv1=[B]\nDirIndex=[u]\nSrv2=[w]\n", rep1: "Count=[u]\n", rep2: "BlkType=[B]\nBlkLen=[u]\n*\nRes1=[B]\nMask=[s11]\nSrv1=[B]\nDirIndex=[u]\nSrv2=[w]\nRes2=[W]\nAttrib=[a]\nTime=[T1]Size=[U]\nName=[s13]\n", fn: null },
  { id: 53, name: "SMBfindnclose", chain: false, req1: "Handle=[u]\n", req2: null, rep1: null, rep2: null, fn: null },
  { id: 52, name: "SMBfindclose", chain: false, req1: "Handle=[u]\n", req2: null, rep1: null, rep2: null, fn: null },
  { id: 208, name: "SMBsends", chain: false, req1: null, req2: "Source=[Z]\nDest=[Z]\n", rep1: null, rep2: null, fn: null },
  { id: 213, name: "SMBsendstrt", chain: false, req1: null, req2: "Source=[Z]\nDest=[Z]\n", rep1: "GroupID=[u]\n", rep2: null, fn: null },
  { id: 214, name: "SMBsendend", chain: false, req1: "GroupID=[u]\n", req2: null, rep1: null, rep2: null, fn: null },
  { id: 215, name: "SMBsendtxt", chain: false, req1: "GroupID=[u]\n", req2: null, rep1: null, rep2: null, fn: null },
  { id: 209, name: "SMBsendb", chain: false, req1: null, req2: "Source=[Z]\nDest=[Z]\n", rep1: null, rep2: null, fn: null },
  { id: 210, name: "SMBfwdname", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 211, name: "SMBcancelf", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 212, name: "SMBgetmac", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 114, name: "SMBnegprot", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: "negprot" },
  { id: 115, name: "SMBsesssetupX", chain: true, req1: null, req2: null, rep1: null, rep2: null, fn: "sesssetup" },
  { id: 117, name: "SMBtconX", chain: true, req1: "Com2=[w]\nOff2=[u]\nFlags=[w]\nPassLen=[u]\nPasswd&Path&Device=\n", req2: null, rep1: "Com2=[w]\nOff2=[u]\n", rep2: "ServiceType=[R]\n", fn: null },
  { id: 36, name: "SMBlockingX", chain: true, req1: null, req2: null, rep1: null, rep2: null, fn: "lockingandx" },
  { id: 50, name: "SMBtrans2", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: "trans2" },
  { id: 51, name: "SMBtranss2", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 14, name: "SMBctemp", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 28, name: "SMBreadBs", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 37, name: "SMBtrans", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: "trans" },
  { id: 160, name: "SMBnttrans", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 161, name: "SMBnttranss", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
  { id: 162, name: "SMBntcreateX", chain: true, req1: "Com2=[w]\nOff2=[u]\nRes=[b]\nNameLen=[lu]\nFlags=[W]\nRootDirectoryFid=[U]\nAccessMask=[W]\nAllocationSize=[L]\nExtFileAttributes=[W]\nShareAccess=[W]\nCreateDisposition=[W]\nCreateOptions=[W]\nImpersonationLevel=[W]\nSecurityFlags=[b]\n", req2: "Path=[C]\n", rep1: "Com2=[w]\nOff2=[u]\nOplockLevel=[b]\nFid=[u]\nCreateAction=[W]\nCreateTime=[T3]LastAccessTime=[T3]LastWriteTime=[T3]ChangeTime=[T3]ExtFileAttributes=[W]\nAllocationSize=[L]\nEndOfFile=[L]\nFileType=[w]\nDeviceState=[w]\nDirectory=[b]\n", rep2: null, fn: null },
  { id: 164, name: "SMBntcancel", chain: false, req1: null, req2: null, rep1: null, rep2: null, fn: null },
];

const OPCODE_NAMES: ReadonlyMap<number, string> = new Map([
  [0, 'QUERY'], [5, 'REGISTRATION'], [6, 'RELEASE'], [7, 'WACK'], [8, 'REFRESH(8)'], [9, 'REFRESH'], [15, 'MULTIHOMED REGISTRATION'],
]);

interface NetbeuiCommand {
  readonly name: string | null;
  readonly nonverbose: string | null;
  readonly verbose: string | null;
}

const NETBEUI_COMMANDS: readonly NetbeuiCommand[] = [
  { name: 'Add Group Name Query', nonverbose: ', [P23]Name to add=[n2]#', verbose: '[P5]ResponseCorrelator=[w]\n[P16]Name to add=[n2]\n' },
  { name: 'Add Name Query', nonverbose: ', [P23]Name to add=[n2]#', verbose: '[P5]ResponseCorrelator=[w]\n[P16]Name to add=[n2]\n' },
  { name: 'Name In Conflict', nonverbose: null, verbose: null },
  { name: 'Status Query', nonverbose: null, verbose: null },
  { name: null, nonverbose: null, verbose: null },
  { name: null, nonverbose: null, verbose: null },
  { name: null, nonverbose: null, verbose: null },
  { name: 'Terminate Trace', nonverbose: null, verbose: null },
  { name: 'Datagram', nonverbose: null, verbose: '[P7]Destination=[n2]\nSource=[n2]\n' },
  { name: 'Broadcast Datagram', nonverbose: null, verbose: '[P7]Destination=[n2]\nSource=[n2]\n' },
  { name: 'Name Query', nonverbose: ', [P7]Name=[n2]#', verbose: '[P1]SessionNumber=[B]\nNameType=[B][P2]\nResponseCorrelator=[w]\nName=[n2]\nName of sender=[n2]\n' },
  { name: null, nonverbose: null, verbose: null },
  { name: null, nonverbose: null, verbose: null },
  { name: 'Add Name Response', nonverbose: ', [P1]GroupName=[w] [P4]Destination=[n2] Source=[n2]#', verbose: 'AddNameInProcess=[B]\nGroupName=[w]\nTransmitCorrelator=[w][P2]\nDestination=[n2]\nSource=[n2]\n' },
  { name: 'Name Recognized', nonverbose: null, verbose: '[P1]Data2=[w]\nTransmitCorrelator=[w]\nResponseCorelator=[w]\nDestination=[n2]\nSource=[n2]\n' },
  { name: 'Status Response', nonverbose: null, verbose: null },
  { name: null, nonverbose: null, verbose: null },
  { name: null, nonverbose: null, verbose: null },
  { name: null, nonverbose: null, verbose: null },
  { name: 'Terminate Trace', nonverbose: null, verbose: null },
  { name: 'Data Ack', nonverbose: null, verbose: '[P3]TransmitCorrelator=[w][P2]\nRemoteSessionNumber=[B]\nLocalSessionNumber=[B]\n' },
  { name: 'Data First/Middle', nonverbose: null, verbose: 'Flags=[{RECEIVE_CONTINUE|NO_ACK||PIGGYBACK_ACK_INCLUDED|}]\nResyncIndicator=[w][P2]\nResponseCorelator=[w]\nRemoteSessionNumber=[B]\nLocalSessionNumber=[B]\n' },
  { name: 'Data Only/Last', nonverbose: null, verbose: 'Flags=[{|NO_ACK|PIGGYBACK_ACK_ALLOWED|PIGGYBACK_ACK_INCLUDED|}]\nResyncIndicator=[w][P2]\nResponseCorelator=[w]\nRemoteSessionNumber=[B]\nLocalSessionNumber=[B]\n' },
  { name: 'Session Confirm', nonverbose: null, verbose: 'Data1=[B]\nData2=[w]\nTransmitCorrelator=[w]\nResponseCorelator=[w]\nRemoteSessionNumber=[B]\nLocalSessionNumber=[B]\n' },
  { name: 'Session End', nonverbose: null, verbose: '[P1]Data2=[w][P4]\nRemoteSessionNumber=[B]\nLocalSessionNumber=[B]\n' },
  { name: 'Session Initialize', nonverbose: null, verbose: 'Data1=[B]\nData2=[w]\nTransmitCorrelator=[w]\nResponseCorelator=[w]\nRemoteSessionNumber=[B]\nLocalSessionNumber=[B]\n' },
  { name: 'No Receive', nonverbose: null, verbose: 'Flags=[{|SEND_NO_ACK}]\nDataBytesAccepted=[b][P4]\nRemoteSessionNumber=[B]\nLocalSessionNumber=[B]\n' },
  { name: 'Receive Outstanding', nonverbose: null, verbose: '[P1]DataBytesAccepted=[b][P4]\nRemoteSessionNumber=[B]\nLocalSessionNumber=[B]\n' },
  { name: 'Receive Continue', nonverbose: null, verbose: '[P2]TransmitCorrelator=[w]\n[P2]RemoteSessionNumber=[B]\nLocalSessionNumber=[B]\n' },
  { name: null, nonverbose: null, verbose: null },
  { name: null, nonverbose: null, verbose: null },
  { name: 'Session Alive', nonverbose: null, verbose: null },
];

const ERROR_CLASSES: readonly { code: number; name: string; table: readonly SmbErrorEntry[] | null }[] = [
  { code: 0, name: 'SUCCESS', table: null },
  { code: 0x01, name: 'ERRDOS', table: DOS_ERRORS },
  { code: 0x02, name: 'ERRSRV', table: SERVER_ERRORS },
  { code: 0x03, name: 'ERRHRD', table: HARD_ERRORS },
  { code: 0x04, name: 'ERRXOS', table: null },
  { code: 0xe1, name: 'ERRRMX1', table: null },
  { code: 0xe2, name: 'ERRRMX2', table: null },
  { code: 0xe3, name: 'ERRRMX3', table: null },
  { code: 0xff, name: 'ERRCMD', table: null },
];

function smbErrorText(errorClass: number, num: number): string {
  const match = ERROR_CLASSES.find((entry) => entry.code === errorClass);
  if (match === undefined) return `ERROR: Unknown error (${errorClass},${num})`;
  const entry = match.table?.find(([, code]) => code === num);
  return entry === undefined ? `${match.name} - ${num}` : `${match.name} - ${entry[0]} (${entry[2]})`;
}

function ntErrorText(code: number): string {
  return NT_ERRORS.get(code) ?? `0x${code.toString(16).padStart(8, '0')}`;
}

function hex(value: number | bigint, upper = false, width = 0): string {
  const text = value.toString(16);
  return (upper ? text.toUpperCase() : text).padStart(width, '0');
}

function atoi(text: string, at: number): number {
  const match = /^\s*[-+]?\d+/.exec(text.slice(at));
  return match === null ? 0 : parseInt(match[0], 10);
}

function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9';
}

function nameTypeText(type: number): string {
  switch (type) {
    case 0: return 'Workstation';
    case 0x03: return 'Client?';
    case 0x20: return 'Server';
    case 0x1d: return 'Master Browser';
    case 0x1b: return 'Domain Controller';
    case 0x1e: return 'Browser Server';
    default: return 'Unknown';
  }
}

function dayName(date: Date): string {
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getUTCDay()];
}

function timeText(epochSeconds: number): string {
  const date = new Date(epochSeconds * 1000);
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][date.getUTCMonth()];
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${dayName(date)} ${month} ${String(date.getUTCDate()).padStart(2, ' ')} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())} ${date.getUTCFullYear()}`;
}

function dosDateToUnix(dosDate: number): number {
  if (dosDate === 0) return 0;
  const p0 = dosDate & 0xff;
  const p1 = (dosDate >>> 8) & 0xff;
  const p2 = (dosDate >>> 16) & 0xff;
  const p3 = (dosDate >>> 24) & 0xff;
  const seconds = 2 * (p0 & 0x1f);
  const minutes = ((p0 >> 5) & 0xff) + ((p1 & 0x7) << 3);
  const hours = (p1 >> 3) & 0xff;
  const day = p2 & 0x1f;
  const month = ((p2 >> 5) & 0xff) + ((p3 & 0x1) << 3) - 1;
  const year = ((p3 >> 1) & 0xff) + 80;
  return Math.floor(Date.UTC(1900 + year, month, day, hours, minutes, seconds) / 1000);
}

function cString(bytes: readonly number[], at: number, limit = Number.MAX_SAFE_INTEGER): string {
  let text = '';
  for (let i = at; i < bytes.length && i - at < limit && bytes[i] !== 0; i++) text += String.fromCharCode(bytes[i]);
  return text;
}

function leftPadded(text: string, width: number, precision: number): string {
  const cut = text.slice(0, precision);
  return cut.padEnd(width, ' ');
}

class Printer {
  out = '';
  protocol: string;
  request = false;
  unicode = false;
  startbuf = 0;

  constructor(private readonly bytes: readonly number[], private readonly ctx: SmbContext, protocol: string) {
    this.protocol = protocol;
  }

  private get state(): SmbState {
    return this.ctx.state;
  }

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new Truncated();
    return this.bytes[at];
  }

  private le(at: number, width: number): number {
    let value = 0;
    for (let i = width - 1; i >= 0; i--) value = value * 256 + this.u8(at + i);
    return value;
  }

  private be(at: number, width: number): number {
    let value = 0;
    for (let i = 0; i < width; i++) value = value * 256 + this.u8(at + i);
    return value;
  }

  private signed(value: number, bits: number): number {
    const limit = 2 ** (bits - 1);
    return value >= limit ? value - 2 ** bits : value;
  }

  private tcheck(at: number, length: number): void {
    if (at + length > this.bytes.length || at < 0) throw new LocalTruncation();
  }

  private emitTruncation(): void {
    this.out += ` [|${this.protocol}]`;
  }

  private magicAt(at: number): boolean {
    return SMB_MAGIC.every((byte, i) => this.bytes[at + i] === byte);
  }

  private printAscii(at: number, length: number): void {
    for (let i = 0; i < length; i++) this.out += printableByte(this.u8(at + i));
  }

  smbDataPrint(buf: number, len: number): void {
    if (len === 0) return;
    let i = 0;
    this.out += `[${hex(i, true, 3)}] `;
    while (i < len) {
      this.out += `${hex(this.u8(buf + i) & 0xff, true, 2)} `;
      i++;
      if (i % 8 === 0) this.out += ' ';
      if (i % 16 === 0) {
        this.printAscii(buf + i - 16, 8);
        this.out += ' ';
        this.printAscii(buf + i - 8, 8);
        this.out += '\n';
        if (i < len) this.out += `[${hex(i, true, 3)}] `;
      }
    }
    if (i % 16 !== 0) {
      let n = 16 - (i % 16);
      this.out += ' ';
      if (n > 8) this.out += ' ';
      while (n-- > 0) this.out += '   ';
      n = Math.min(8, i % 16);
      this.printAscii(buf + i - (i % 16), n);
      this.out += ' ';
      n = (i % 16) - n;
      if (n > 0) this.printAscii(buf + i - n, n);
      this.out += '\n';
    }
  }

  private writeBits(value: number, format: string): void {
    let rest = format;
    let i = 0;
    for (let at = rest.indexOf('|'); at !== -1; at = rest.indexOf('|')) {
      if (at > 0 && (value & (1 << i)) !== 0) this.out += `${rest.slice(0, at)} `;
      rest = rest.slice(at + 1);
      i++;
    }
  }

  private nameInterpret(at: number, maxbuf: number): { type: number; name: number[] } {
    const name: number[] = [];
    if (at >= maxbuf) return { type: -1, name };
    let len = Math.trunc(this.u8(at) / 2);
    let position = at + 1;
    if (len > 30 || len === 0) return { type: 0, name };
    while (len > 0) {
      if (position + 2 > this.bytes.length) return { type: -1, name };
      if (position + 1 >= maxbuf) return { type: -1, name };
      const high = this.u8(position);
      const low = this.u8(position + 1);
      if (high < 0x41 || high > 0x50 || low < 0x41 || low > 0x50) return { type: 0, name };
      name.push(((high - 0x41) << 4) + (low - 0x41));
      position += 2;
      len--;
    }
    return { type: (name[name.length - 1] << 24) >> 24, name };
  }

  private namePointer(buf: number, ofs: number, maxbuf: number): number | null {
    let p = buf + ofs;
    if (p >= maxbuf) return null;
    const c = this.u8(p);
    if ((c & 0xc0) === 0xc0) {
      if (p + 2 > this.bytes.length) return null;
      if (p + 1 >= maxbuf) return null;
      const l = this.be(p, 2) & 0x3fff;
      if (l === 0) return null;
      p = buf + l;
      if (p >= maxbuf) return null;
      if (p + 1 > this.bytes.length) return null;
    }
    return p;
  }

  private nameLength(s: number, maxbuf: number): number {
    const start = s;
    if (s >= maxbuf) return -1;
    const c = this.u8(s);
    if ((c & 0xc0) === 0xc0) return 2;
    let at = s;
    while (this.u8(at) !== 0) {
      if (at >= maxbuf) return -1;
      at += this.u8(at) + 1;
      if (at + 1 > this.bytes.length) return -1;
    }
    return at - start + 1;
  }

  private unistr(start: number, strsize: number, nullTerminated: boolean, useUnicode: boolean): { text: string; end: number | null } {
    let s = start;
    let size = strsize;
    let text = '';
    try {
      if (useUnicode && (s - this.startbuf) % 2 !== 0) {
        this.tcheck(s, 1);
        s++;
      }
      if (nullTerminated) {
        size = 0;
        let sp = s;
        if (!useUnicode) {
          for (;;) {
            const c = this.u8(sp);
            sp++;
            size++;
            if (c === 0) break;
          }
        } else {
          for (;;) {
            const c = this.le(sp, 2);
            sp += 2;
            size += 2;
            if (c === 0) break;
          }
        }
      }
      const append = (c: number): void => {
        if (text.length < MAX_UNISTR_SIZE) text += c >= 0x20 && c <= 0x7e ? String.fromCharCode(c) : '.';
      };
      if (!useUnicode) {
        while (size !== 0) {
          const c = this.u8(s);
          s++;
          size--;
          if (c === 0) {
            this.tcheck(s, size);
            s += size;
            size = 0;
            break;
          }
          append(c);
        }
      } else {
        while (size > 1) {
          const c = this.le(s, 2);
          s += 2;
          size -= 2;
          if (c === 0) {
            this.tcheck(s, size);
            s += size;
            size = 0;
            break;
          }
          append(c);
        }
        if (size === 1) {
          this.tcheck(s, 1);
          s++;
        }
      }
      return { text, end: s };
    } catch (error) {
      if (error instanceof LocalTruncation) return { text, end: null };
      throw error;
    }
  }

  private fdata1(start: number, format: string, maxbuf: number, unicodestr: boolean): number | null {
    let buf = start;
    let reverse = false;
    let at = 0;
    try {
      while (at < format.length && buf < maxbuf) {
        const ch = format[at];
        switch (ch) {
          case 'a':
            this.writeBits(this.u8(buf), FILE_ATTRIBUTES);
            buf++;
            at++;
            break;
          case 'A':
            this.writeBits(this.le(buf, 2), FILE_ATTRIBUTES);
            buf += 2;
            at++;
            break;
          case '{': {
            at++;
            const close = format.indexOf('}', at);
            let length = close - at;
            if (length > 127) length = 127;
            const bitFormat = format.slice(at, at + length);
            at = close + 1;
            this.writeBits(this.u8(buf), bitFormat);
            buf++;
            break;
          }
          case 'P': {
            const length = atoi(format, at + 1);
            this.tcheck(buf, length);
            buf += length;
            at++;
            while (isDigit(format[at])) at++;
            break;
          }
          case 'r':
            reverse = !reverse;
            at++;
            break;
          case 'b': {
            const x = this.u8(buf);
            this.out += `${x} (0x${hex(x)})`;
            buf += 1;
            at++;
            break;
          }
          case 'd': {
            const x = this.signed(reverse ? this.be(buf, 2) : this.le(buf, 2), 16);
            this.out += `${x} (0x${hex(x >>> 0)})`;
            buf += 2;
            at++;
            break;
          }
          case 'D': {
            const x = this.signed(reverse ? this.be(buf, 4) : this.le(buf, 4), 32);
            this.out += `${x} (0x${hex(x >>> 0)})`;
            buf += 4;
            at++;
            break;
          }
          case 'L': {
            const low = reverse ? this.be(buf + 4, 4) : this.le(buf, 4);
            const high = reverse ? this.be(buf, 4) : this.le(buf + 4, 4);
            const x = (BigInt(high) << 32n) | BigInt(low);
            this.out += `${x} (0x${hex(x)})`;
            buf += 8;
            at++;
            break;
          }
          case 'u': {
            const x = reverse ? this.be(buf, 2) : this.le(buf, 2);
            this.out += `${x} (0x${hex(x)})`;
            buf += 2;
            at++;
            break;
          }
          case 'U': {
            const x = reverse ? this.be(buf, 4) : this.le(buf, 4);
            this.out += `${x} (0x${hex(x)})`;
            buf += 4;
            at++;
            break;
          }
          case 'M': {
            this.tcheck(buf, 8);
            const x1 = reverse ? this.be(buf, 4) : this.le(buf, 4);
            const x2 = reverse ? this.be(buf + 4, 4) : this.le(buf + 4, 4);
            const x = (BigInt(x1) << 32n) | BigInt(x2);
            this.out += `${x} (0x${hex(x)})`;
            buf += 8;
            at++;
            break;
          }
          case 'B': {
            this.out += `0x${hex(this.u8(buf), true)}`;
            buf += 1;
            at++;
            break;
          }
          case 'w': {
            const x = reverse ? this.be(buf, 2) : this.le(buf, 2);
            this.out += `0x${hex(x, true)}`;
            buf += 2;
            at++;
            break;
          }
          case 'W': {
            const x = reverse ? this.be(buf, 4) : this.le(buf, 4);
            this.out += `0x${hex(x, true)}`;
            buf += 4;
            at++;
            break;
          }
          case 'l': {
            at++;
            switch (format[at]) {
              case 'b':
                this.state.stringlen = this.u8(buf);
                this.state.stringlenIsSet = true;
                this.out += `${this.state.stringlen}`;
                buf += 1;
                break;
              case 'd':
              case 'u':
                this.state.stringlen = reverse ? this.be(buf, 2) : this.le(buf, 2);
                this.state.stringlenIsSet = true;
                this.out += `${this.state.stringlen}`;
                buf += 2;
                break;
              case 'D':
              case 'U':
                this.state.stringlen = reverse ? this.be(buf, 4) : this.le(buf, 4);
                this.state.stringlenIsSet = true;
                this.out += `${this.state.stringlen}`;
                buf += 4;
                break;
            }
            at++;
            break;
          }
          case 'S':
          case 'R': {
            const result = this.unistr(buf, 0, true, ch === 'R' ? false : unicodestr);
            this.out += result.text;
            if (result.end === null) throw new LocalTruncation();
            buf = result.end;
            at++;
            break;
          }
          case 'Z':
          case 'Y': {
            const type = this.u8(buf);
            if (type !== 4 && type !== 2) {
              this.out += `Error! ASCIIZ buffer of type ${type}`;
              return maxbuf;
            }
            const result = this.unistr(buf + 1, 0, true, ch === 'Y' ? false : unicodestr);
            this.out += result.text;
            if (result.end === null) throw new LocalTruncation();
            buf = result.end;
            at++;
            break;
          }
          case 's': {
            const length = atoi(format, at + 1);
            this.tcheck(buf, length);
            this.out += leftPadded(cString(this.bytes, buf, length), length, length);
            buf += length;
            at++;
            while (isDigit(format[at])) at++;
            break;
          }
          case 'c': {
            if (!this.state.stringlenIsSet) {
              this.out += '{stringlen not set}';
              throw new LocalTruncation();
            }
            this.tcheck(buf, this.state.stringlen);
            this.out += leftPadded(cString(this.bytes, buf, this.state.stringlen), this.state.stringlen, this.state.stringlen);
            buf += this.state.stringlen;
            at++;
            while (isDigit(format[at])) at++;
            break;
          }
          case 'C': {
            if (!this.state.stringlenIsSet) {
              this.out += '{stringlen not set}';
              throw new LocalTruncation();
            }
            const result = this.unistr(buf, this.state.stringlen, false, unicodestr);
            this.out += result.text;
            if (result.end === null) throw new LocalTruncation();
            buf = result.end;
            at++;
            break;
          }
          case 'h': {
            let length = atoi(format, at + 1);
            this.tcheck(buf, length);
            while (length-- > 0) {
              this.out += hex(this.u8(buf), false, 2);
              buf++;
            }
            at++;
            while (isDigit(format[at])) at++;
            break;
          }
          case 'n': {
            const type = atoi(format, at + 1);
            if (type === 1) {
              const pointer = this.namePointer(this.startbuf, buf - this.startbuf, maxbuf);
              if (pointer === null) throw new LocalTruncation();
              const interpreted = this.nameInterpret(pointer, maxbuf);
              if (interpreted.type < 0) throw new LocalTruncation();
              const length = this.nameLength(buf, maxbuf);
              if (length < 0) throw new LocalTruncation();
              buf += length;
              const nul = interpreted.name.indexOf(0);
              const name = String.fromCharCode(...(nul === -1 ? interpreted.name : interpreted.name.slice(0, nul)));
              this.out += `${leftPadded(name, 15, 15)} NameType=0x${hex(interpreted.type, true, 2)} (${nameTypeText(interpreted.type)})`;
            } else if (type === 2) {
              const nameType = this.u8(buf + 15);
              this.out += `${leftPadded(cString(this.bytes, buf), 15, 15)} NameType=0x${hex(nameType, true, 2)} (${nameTypeText(nameType)})`;
              buf += 16;
            }
            at++;
            while (isDigit(format[at])) at++;
            break;
          }
          case 'T': {
            let seconds = 0;
            switch (atoi(format, at + 1)) {
              case 1: {
                const x = this.le(buf, 4);
                seconds = x === 0 || x === 0xffffffff ? 0 : dosDateToUnix(x);
                buf += 4;
                break;
              }
              case 2: {
                const x = this.le(buf, 4);
                seconds = x === 0 || x === 0xffffffff ? 0 : dosDateToUnix((((x & 0xffff) << 16) | ((x & 0xffff0000) >>> 16)) >>> 0);
                buf += 4;
                break;
              }
              case 3: {
                this.tcheck(buf, 8);
                let d = (this.le(buf + 4, 4) * 256.0 + this.u8(buf + 3)) * (1.0e-7 * (1 << 24));
                d -= 369.0 * 365.25 * 24 * 60 * 60;
                d += 3 * 24 * 60 * 60 + 6 * 60 * 60 + 2;
                seconds = d < 0 ? 0 : Math.trunc(d);
                buf += 8;
                break;
              }
              default:
                seconds = 0;
            }
            this.out += `${seconds !== 0 ? timeText(seconds) : 'NULL'}\n`;
            at++;
            while (isDigit(format[at])) at++;
            break;
          }
          default:
            this.out += ch;
            at++;
        }
      }
      if (buf >= maxbuf && at < format.length) this.out += 'END OF BUFFER\n';
      return buf;
    } catch (error) {
      if (error instanceof LocalTruncation) {
        this.emitTruncation();
        return null;
      }
      throw error;
    }
  }

  fdata(start: number, format: string, maxbuf: number, unicodestr: boolean): number | null {
    let buf = start;
    let at = 0;
    while (at < format.length) {
      const ch = format[at];
      switch (ch) {
        case '*': {
          at++;
          const rest = format.slice(at);
          while (buf < maxbuf) {
            this.state.depth++;
            let next: number | null;
            if (this.state.depth === 10) {
              this.out += '(too many nested levels, not recursing)';
              next = buf;
            } else {
              next = this.fdata(buf, rest, maxbuf, unicodestr);
            }
            this.state.depth--;
            if (next === null) return null;
            if (next === buf) return buf;
            buf = next;
          }
          return buf;
        }
        case '|':
          at++;
          if (buf >= maxbuf) return buf;
          break;
        case '%':
          at++;
          buf = maxbuf;
          break;
        case '#':
          return buf;
        case '[': {
          at++;
          if (buf >= maxbuf) return buf;
          const close = format.indexOf(']', at);
          if (close - at + 1 > 128) return buf;
          const item = format.slice(at, close);
          at = close + 1;
          const next = this.fdata1(buf, item, maxbuf, unicodestr);
          if (next === null) {
            if (format[at] === '\n') this.out += '\n';
            return null;
          }
          buf = next;
          break;
        }
        default:
          this.out += ch;
          at++;
      }
    }
    if (this.state.depth === 0 && buf < maxbuf) {
      const length = maxbuf - buf;
      this.out += `Data: (${length} bytes)\n`;
      this.smbDataPrint(buf, length);
      return buf + length;
    }
    return buf;
  }

  private findFunction(id: number): SmbFunction {
    return SMB_FUNCTIONS.find((entry) => entry.id === id) ?? SMB_FUNCTIONS[0];
  }

  private between(high: number, low: number): number {
    return (high - low) >>> 0;
  }

  private trans2FindFirst(param: number, data: number, pcnt: number, dcnt: number): void {
    const format = this.request
      ? 'Attribute=[A]\nSearchCount=[u]\nFlags=[w]\nLevel=[uP4]\nFile=[S]\n'
      : 'Handle=[w]\nCount=[u]\nEOS=[w]\nEoffset=[u]\nLastNameOfs=[w]\n';
    this.fdata(param, format, param + pcnt, this.unicode);
    if (dcnt !== 0) {
      this.out += 'data:\n';
      this.smbDataPrint(data, dcnt);
    }
  }

  private trans2QfsInfo(param: number, data: number, pcnt: number, dcnt: number): void {
    if (this.request) {
      this.state.trans2Level = this.le(param, 2);
      this.fdata(param, 'InfoLevel=[u]\n', param + pcnt, this.unicode);
    } else {
      let format: string;
      switch (this.state.trans2Level) {
        case 1: format = 'idFileSystem=[W]\nSectorUnit=[U]\nUnit=[U]\nAvail=[U]\nSectorSize=[u]\n'; break;
        case 2: format = 'CreationTime=[T2]VolNameLength=[lb]\nVolumeLabel=[c]\n'; break;
        case 0x105: format = 'Capabilities=[W]\nMaxFileLen=[U]\nVolNameLen=[lU]\nVolume=[C]\n'; break;
        default: format = 'UnknownLevel\n';
      }
      this.fdata(data, format, data + dcnt, this.unicode);
    }
    if (dcnt !== 0) {
      this.out += 'data:\n';
      this.smbDataPrint(data, dcnt);
    }
  }

  private printTrans2(words: number, dat: number, buf: number, maxbuf: number): void {
    try {
      const w = words + 1;
      this.tcheck(words, 1);
      let pcnt: number;
      let dcnt: number;
      let param: number;
      let data: number;
      if (this.request) {
        this.tcheck(w + 28, 2);
        pcnt = this.le(w + 18, 2);
        param = buf + this.le(w + 20, 2);
        dcnt = this.le(w + 22, 2);
        data = buf + this.le(w + 24, 2);
        this.state.trans2Function = TRANS2_FUNCTIONS.find((entry) => entry.id === this.le(w + 28, 2)) ?? TRANS2_FUNCTIONS[0];
      } else {
        if (this.u8(words) === 0) {
          this.out += `${this.state.trans2Function.name}\n`;
          this.out += 'Trans2Interim\n';
          return;
        }
        this.tcheck(w + 14, 2);
        pcnt = this.le(w + 6, 2);
        param = buf + this.le(w + 8, 2);
        dcnt = this.le(w + 12, 2);
        data = buf + this.le(w + 14, 2);
      }
      const fn = this.state.trans2Function;
      this.out += `${fn.name} param_length=${pcnt} data_length=${dcnt}\n`;
      let f1: string | null;
      let f2: string | null;
      if (this.request) {
        if (this.u8(words) === 8) {
          this.fdata(words + 1, 'Trans2Secondary\nTotParam=[u]\nTotData=[u]\nParamCnt=[u]\nParamOff=[u]\nParamDisp=[u]\nDataCnt=[u]\nDataOff=[u]\nDataDisp=[u]\nHandle=[u]\n', maxbuf, this.unicode);
          return;
        }
        this.fdata(words + 1, 'TotParam=[u]\nTotData=[u]\nMaxParam=[u]\nMaxData=[u]\nMaxSetup=[b][P1]\nFlags=[w]\nTimeOut=[D]\nRes1=[w]\nParamCnt=[u]\nParamOff=[u]\nDataCnt=[u]\nDataOff=[u]\nSetupCnt=[b][P1]\n', words + 1 + 28, this.unicode);
        f1 = fn.req1;
        f2 = fn.req2;
      } else {
        this.fdata(words + 1, 'TotParam=[u]\nTotData=[u]\nRes1=[w]\nParamCnt=[u]\nParamOff=[u]\nParamDisp[u]\nDataCnt=[u]\nDataOff=[u]\nDataDisp=[u]\nSetupCnt=[b][P1]\n', words + 1 + 20, this.unicode);
        f1 = fn.rep1;
        f2 = fn.rep2;
      }
      const bcc = this.le(dat, 2);
      this.out += `smb_bcc=${bcc}\n`;
      if (fn.fn === 'findfirst') this.trans2FindFirst(param, data, pcnt, dcnt);
      else if (fn.fn === 'qfsinfo') this.trans2QfsInfo(param, data, pcnt, dcnt);
      else {
        this.fdata(param, f1 ?? 'Parameters=\n', param + pcnt, this.unicode);
        this.fdata(data, f2 ?? 'Data=\n', data + dcnt, this.unicode);
      }
    } catch (error) {
      if (error instanceof LocalTruncation) {
        this.emitTruncation();
        return;
      }
      throw error;
    }
  }

  private printBrowse(param: number, paramlen: number, data: number, datalen: number): void {
    const maxbuf = data + datalen;
    const command = this.u8(data);
    this.fdata(param, 'BROWSE PACKET\n|Param ', param + paramlen, this.unicode);
    const browse = (suffix: string): void => {
      this.fdata(data, `BROWSE PACKET:\n${suffix}`, maxbuf, this.unicode);
    };
    switch (command) {
      case 0xf: browse('Type=[B] (LocalMasterAnnouncement)\nUpdateCount=[w]\nRes1=[B]\nAnnounceInterval=[u]\nName=[n2]\nMajorVersion=[B]\nMinorVersion=[B]\nServerType=[W]\nElectionVersion=[w]\nBrowserConstant=[w]\n'); break;
      case 0x1: browse('Type=[B] (HostAnnouncement)\nUpdateCount=[w]\nRes1=[B]\nAnnounceInterval=[u]\nName=[n2]\nMajorVersion=[B]\nMinorVersion=[B]\nServerType=[W]\nElectionVersion=[w]\nBrowserConstant=[w]\n'); break;
      case 0x2: browse('Type=[B] (AnnouncementRequest)\nFlags=[B]\nReplySystemName=[S]\n'); break;
      case 0xc: browse('Type=[B] (WorkgroupAnnouncement)\nUpdateCount=[w]\nRes1=[B]\nAnnounceInterval=[u]\nName=[n2]\nMajorVersion=[B]\nMinorVersion=[B]\nServerType=[W]\nCommentPointer=[W]\nServerName=[S]\n'); break;
      case 0x8: browse('Type=[B] (ElectionFrame)\nElectionVersion=[B]\nOSSummary=[W]\nUptime=[(W, W)]\nServerName=[S]\n'); break;
      case 0xb: browse('Type=[B] (BecomeBackupBrowser)\nName=[S]\n'); break;
      case 0x9: browse('Type=[B] (GetBackupList)\nListCount?=[B]\nToken=[W]\n'); break;
      case 0xa: browse('Type=[B] (BackupListResponse)\nServerCount?=[B]\nToken=[W]\n*Name=[S]\n'); break;
      case 0xd: browse('Type=[B] (MasterAnnouncement)\nMasterName=[S]\n'); break;
      case 0xe: browse('Type=[B] (ResetBrowser)\nOptions=[B]\n'); break;
      default: this.fdata(data, 'Unknown Browser Frame ', maxbuf, this.unicode);
    }
  }

  private printIpc(param: number, paramlen: number, data: number, datalen: number): void {
    if (paramlen !== 0) this.fdata(param, 'Command=[w]\nStr1=[S]\nStr2=[S]\n', param + paramlen, this.unicode);
    if (datalen !== 0) this.fdata(data, 'IPC ', data + datalen, this.unicode);
  }

  private printTrans(words: number, data1: number, buf: number, maxbuf: number): void {
    try {
      const w = words + 1;
      let paramlen: number;
      let param: number;
      let datalen: number;
      let data: number;
      let f1: string;
      let f2: string;
      const f3 = '|Param ';
      const f4 = '|Data ';
      if (this.request) {
        this.tcheck(w + 24, 2);
        paramlen = this.le(w + 18, 2);
        param = buf + this.le(w + 20, 2);
        datalen = this.le(w + 22, 2);
        data = buf + this.le(w + 24, 2);
        f1 = 'TotParamCnt=[u]\nTotDataCnt=[u]\nMaxParmCnt=[u]\nMaxDataCnt=[u]\nMaxSCnt=[u]\nTransFlags=[w]\nRes1=[w]\nRes2=[w]\nRes3=[w]\nParamCnt=[u]\nParamOff=[u]\nDataCnt=[u]\nDataOff=[u]\nSUCnt=[u]\n';
        f2 = '|Name=[S]\n';
      } else {
        this.tcheck(w + 14, 2);
        paramlen = this.le(w + 6, 2);
        param = buf + this.le(w + 8, 2);
        datalen = this.le(w + 12, 2);
        data = buf + this.le(w + 14, 2);
        f1 = 'TotParamCnt=[u]\nTotDataCnt=[u]\nRes1=[u]\nParamCnt=[u]\nParamOff=[u]\nRes2=[u]\nDataCnt=[u]\nDataOff=[u]\nRes3=[u]\nLsetup=[u]\n';
        f2 = '|Unknown ';
      }
      this.fdata(words + 1, f1, Math.min(words + 1 + 2 * this.u8(words), maxbuf), this.unicode);
      const bcc = this.le(data1, 2);
      this.out += `smb_bcc=${bcc}\n`;
      if (bcc > 0) {
        this.fdata(data1 + 2, f2, maxbuf - (paramlen + datalen), this.unicode);
        this.tcheck(data1 + 2, MAILSLOT_BROWSE.length + 1);
        if (cString(this.bytes, data1 + 2) === MAILSLOT_BROWSE) {
          this.printBrowse(param, paramlen, data, datalen);
          return;
        }
        this.tcheck(data1 + 2, PIPE_LANMAN.length + 1);
        if (cString(this.bytes, data1 + 2) === PIPE_LANMAN) {
          this.printIpc(param, paramlen, data, datalen);
          return;
        }
        if (paramlen !== 0) this.fdata(param, f3, Math.min(param + paramlen, maxbuf), this.unicode);
        if (datalen !== 0) this.fdata(data, f4, Math.min(data + datalen, maxbuf), this.unicode);
      }
    } catch (error) {
      if (error instanceof LocalTruncation) {
        this.emitTruncation();
        return;
      }
      throw error;
    }
  }

  private dataAfterCount(data: number, maxbuf: number, f2: string | null): void {
    const bcc = this.le(data, 2);
    this.out += `smb_bcc=${bcc}\n`;
    if (bcc > 0) {
      if (f2 !== null) this.fdata(data + 2, f2, Math.min(data + 2 + this.le(data, 2), maxbuf), this.unicode);
      else this.smbDataPrint(data + 2, Math.min(this.le(data, 2), this.between(maxbuf, data + 2)));
    }
  }

  private printNegprot(words: number, data: number, _buf: number, maxbuf: number): void {
    const wct = this.u8(words);
    let f1: string | null = null;
    let f2: string | null = null;
    if (this.request) f2 = '*|Dialect=[Y]\n';
    else if (wct === 1) f1 = 'Core Protocol\nDialectIndex=[u]';
    else if (wct === 17) f1 = 'NT1 Protocol\nDialectIndex=[u]\nSecMode=[B]\nMaxMux=[u]\nNumVcs=[u]\nMaxBuffer=[U]\nRawSize=[U]\nSessionKey=[W]\nCapabilities=[W]\nServerTime=[T3]TimeZone=[u]\nCryptKey=';
    else if (wct === 13) f1 = 'Coreplus/Lanman1/Lanman2 Protocol\nDialectIndex=[u]\nSecMode=[w]\nMaxXMit=[u]\nMaxMux=[u]\nMaxVcs=[u]\nBlkMode=[w]\nSessionKey=[W]\nServerTime=[T1]TimeZone=[u]\nRes=[W]\nCryptKey=';
    if (f1 !== null) this.fdata(words + 1, f1, Math.min(words + 1 + wct * 2, maxbuf), this.unicode);
    else this.smbDataPrint(words + 1, Math.min(wct * 2, this.between(maxbuf, words + 1)));
    this.dataAfterCount(data, maxbuf, f2);
  }

  private printSesssetup(words: number, data: number, _buf: number, maxbuf: number): void {
    const wct = this.u8(words);
    let f1: string | null = null;
    let f2: string | null = null;
    if (this.request) {
      f1 = wct === 10
        ? 'Com2=[w]\nOff2=[u]\nBufSize=[u]\nMpxMax=[u]\nVcNum=[u]\nSessionKey=[W]\nPassLen=[u]\nCryptLen=[u]\nCryptOff=[u]\nPass&Name=\n'
        : 'Com2=[B]\nRes1=[B]\nOff2=[u]\nMaxBuffer=[u]\nMaxMpx=[u]\nVcNumber=[u]\nSessionKey=[W]\nCaseInsensitivePasswordLength=[u]\nCaseSensitivePasswordLength=[u]\nRes=[W]\nCapabilities=[W]\nPass1&Pass2&Account&Domain&OS&LanMan=\n';
    } else if (wct === 3) {
      f1 = 'Com2=[w]\nOff2=[u]\nAction=[w]\n';
    } else if (wct === 13) {
      f1 = 'Com2=[B]\nRes=[B]\nOff2=[u]\nAction=[w]\n';
      f2 = 'NativeOS=[S]\nNativeLanMan=[S]\nPrimaryDomain=[S]\n';
    }
    if (f1 !== null) this.fdata(words + 1, f1, Math.min(words + 1 + wct * 2, maxbuf), this.unicode);
    else this.smbDataPrint(words + 1, Math.min(wct * 2, this.between(maxbuf, words + 1)));
    this.dataAfterCount(data, maxbuf, f2);
  }

  private printLockingAndX(words: number, data: number, _buf: number, maxbuf: number): void {
    const wct = this.u8(words);
    let f1: string;
    let f2: string | null = null;
    if (this.request) {
      f1 = 'Com2=[w]\nOff2=[u]\nHandle=[u]\nLockType=[w]\nTimeOut=[D]\nUnlockCount=[u]\nLockCount=[u]\n';
      f2 = (this.u8(words + 7) & 0x10) !== 0 ? '*Process=[u]\n[P2]Offset=[M]\nLength=[M]\n' : '*Process=[u]\nOffset=[D]\nLength=[U]\n';
    } else {
      f1 = 'Com2=[w]\nOff2=[u]\n';
    }
    const maxwords = Math.min(words + 1 + wct * 2, maxbuf);
    if (wct !== 0) this.fdata(words + 1, f1, maxwords, this.unicode);
    this.dataAfterCount(data, maxbuf, f2);
  }

  private printSmb(buf: number, maxbuf: number): void {
    this.protocol = 'smb';
    this.request = (this.u8(buf + 9) & 0x80) === 0;
    this.startbuf = buf;
    let command = this.u8(buf + 4);
    let fn = this.findFunction(command);
    if (this.ctx.verbose > 1) this.out += '\n';
    this.out += `SMB PACKET: ${fn.name} (${this.request ? 'REQUEST' : 'REPLY'})`;
    if (this.ctx.verbose < 2) return;
    this.out += '\n';
    const flags2 = this.le(buf + 10, 2);
    this.unicode = (flags2 & 0x8000) !== 0;
    const ntErrorCodes = (flags2 & 0x4000) !== 0;
    this.fdata(buf, SMB_HEADER, buf + 33, this.unicode);
    if (ntErrorCodes) {
      const ntError = this.le(buf + 5, 4);
      if (ntError !== 0) this.out += `NTError = ${ntErrorText(ntError)}\n`;
    } else if (this.u8(buf + 5) !== 0) {
      this.out += `SMBError = ${smbErrorText(this.u8(buf + 5), this.le(buf + 7, 2))}\n`;
    }
    let smboffset = 32;
    for (;;) {
      const words = buf + smboffset;
      const wct = this.u8(words);
      const data = words + 1 + wct * 2;
      const maxwords = Math.min(data, maxbuf);
      const f1 = this.request ? fn.req1 : fn.rep1;
      const f2 = this.request ? fn.req2 : fn.rep2;
      this.state.stringlen = 0;
      this.state.stringlenIsSet = false;
      if (fn.fn !== null) {
        switch (fn.fn) {
          case 'negprot': this.printNegprot(words, data, buf, maxbuf); break;
          case 'sesssetup': this.printSesssetup(words, data, buf, maxbuf); break;
          case 'lockingandx': this.printLockingAndX(words, data, buf, maxbuf); break;
          case 'trans2': this.printTrans2(words, data, buf, maxbuf); break;
          case 'trans': this.printTrans(words, data, buf, maxbuf); break;
        }
      } else {
        if (wct !== 0) {
          if (f1 !== null) this.fdata(words + 1, f1, words + 1 + wct * 2, this.unicode);
          else {
            for (let i = 0; words + 1 + 2 * i < maxwords; i++) {
              const v = this.le(words + 1 + 2 * i, 2);
              this.out += `smb_vwv[${i}]=${v} (0x${hex(v, true)})\n`;
            }
          }
        }
        const bcc = this.le(data, 2);
        this.out += `smb_bcc=${bcc}\n`;
        if (f2 !== null) {
          if (bcc > 0) this.fdata(data + 2, f2, data + 2 + bcc, this.unicode);
        } else if (bcc > 0) {
          this.out += 'smb_buf[]=\n';
          this.smbDataPrint(data + 2, Math.min(bcc, this.between(maxbuf, data + 2)));
        }
      }
      if (!fn.chain) break;
      if (wct === 0) break;
      command = this.u8(words + 1);
      if (command === 0xff) break;
      const newOffset = this.le(words + 3, 2);
      fn = this.findFunction(command);
      this.out += `\nSMB PACKET: ${fn.name} (${this.request ? 'REQUEST' : 'REPLY'}) (CHAINED)\n`;
      if (newOffset <= smboffset) {
        this.out += `Bad andX offset: ${newOffset} <= ${smboffset}\n`;
        break;
      }
      smboffset = newOffset;
    }
  }

  nbtTcp(length: number): void {
    this.protocol = 'nbt_tcp';
    try {
      if (length < 4) throw new LocalTruncation();
      let caplen = this.bytes.length;
      if (caplen < 4) throw new LocalTruncation();
      const maxbuf = caplen;
      let data = 0;
      const type = this.u8(data);
      const nbtLen = this.be(data + 2, 2);
      let remaining = length - 4;
      caplen -= 4;
      this.startbuf = data;
      if (this.ctx.verbose < 2) {
        this.out += ' NBT Session Packet: ';
        switch (type) {
          case 0x00: this.out += 'Session Message'; break;
          case 0x81: this.out += 'Session Request'; break;
          case 0x82: this.out += 'Session Granted'; break;
          case 0x83: {
            if (nbtLen < 4 || remaining < 4 || caplen < 4) throw new LocalTruncation();
            const ecode = this.u8(data + 4);
            this.out += 'Session Reject, ';
            this.out += this.rejectText(ecode);
            break;
          }
          case 0x85: this.out += 'Session Keepalive'; break;
          default: this.fdata(data, 'Unknown packet type [rB]', maxbuf, false);
        }
        return;
      }
      this.out += '\n>>> NBT Session Packet\n';
      switch (type) {
        case 0x00: {
          const next = this.fdata(data, '[P1]NBT Session Message\nFlags=[B]\nLength=[ru]\n', data + 4, false);
          if (next === null) break;
          data = next;
          if (nbtLen >= 4 && caplen >= 4 && this.magicAt(data)) {
            if (nbtLen > caplen) {
              if (nbtLen > remaining) this.out += 'WARNING: Packet is continued in later TCP segments\n';
              else this.out += `WARNING: Short packet. Try increasing the snap length by ${nbtLen - caplen}\n`;
            }
            this.printSmb(data, maxbuf > data + nbtLen ? data + nbtLen : maxbuf);
          } else {
            this.out += 'Session packet:(raw data or continuation?)\n';
          }
          break;
        }
        case 0x81:
          this.fdata(data, '[P1]NBT Session Request\nFlags=[B]\nLength=[ru]\nDestination=[n1]\nSource=[n1]\n', maxbuf, false);
          break;
        case 0x82:
          this.fdata(data, '[P1]NBT Session Granted\nFlags=[B]\nLength=[ru]\n', maxbuf, false);
          break;
        case 0x83: {
          const original = data;
          const next = this.fdata(data, '[P1]NBT SessionReject\nFlags=[B]\nLength=[ru]\nReason=[B]\n', maxbuf, false);
          if (next === null) break;
          if (nbtLen >= 1 && caplen >= 1) this.out += `${this.rejectText(this.u8(original + 4))}\n`;
          break;
        }
        case 0x85:
          this.fdata(data, '[P1]NBT Session Keepalive\nFlags=[B]\nLength=[ru]\n', maxbuf, false);
          break;
        default:
          this.fdata(data, 'NBT - Unknown packet type\nType=[B]\n', maxbuf, false);
      }
    } catch (error) {
      if (error instanceof LocalTruncation) {
        this.emitTruncation();
        return;
      }
      throw error;
    }
  }

  private rejectText(ecode: number): string {
    switch (ecode) {
      case 0x80: return 'Not listening on called name';
      case 0x81: return 'Not listening for calling name';
      case 0x82: return 'Called name not present';
      case 0x83: return 'Called name present, but insufficient resources';
      default: return `Unspecified error 0x${hex(ecode, true)}`;
    }
  }

  smbTcp(length: number): void {
    this.protocol = 'smb_tcp';
    try {
      if (length < 4) throw new LocalTruncation();
      let caplen = this.bytes.length;
      if (caplen < 4) throw new LocalTruncation();
      const maxbuf = caplen;
      const smbLen = this.be(1, 3);
      const remaining = length - 4;
      caplen -= 4;
      this.startbuf = 0;
      const data = 4;
      if (smbLen >= 4 && caplen >= 4 && this.magicAt(data)) {
        if (smbLen > caplen) {
          if (smbLen > remaining) this.out += ' WARNING: Packet is continued in later TCP segments\n';
          else this.out += ` WARNING: Short packet. Try increasing the snap length by ${smbLen - caplen}\n`;
        } else {
          this.out += ' ';
        }
        this.printSmb(data, maxbuf > data + smbLen ? data + smbLen : maxbuf);
      } else {
        this.out += ' SMB-over-TCP packet:(raw data or continuation?)\n';
      }
    } catch (error) {
      if (error instanceof LocalTruncation) {
        this.emitTruncation();
        return;
      }
      throw error;
    }
  }

  nbtUdp137(length: number): void {
    this.protocol = 'nbt_udp137';
    const data = 0;
    const maxbuf = data + length;
    const transactionId = this.be(data, 2);
    const response = this.u8(data + 2) >> 7;
    const opcode = (this.u8(data + 2) >> 3) & 0xf;
    const nmFlags = ((this.u8(data + 2) & 0x7) << 4) + (this.u8(data + 3) >> 4);
    const rcode = this.u8(data + 3) & 0xf;
    const qdcount = this.be(data + 4, 2);
    const ancount = this.be(data + 6, 2);
    const nscount = this.be(data + 8, 2);
    const arcount = this.be(data + 10, 2);
    this.startbuf = data;
    if (maxbuf <= data) return;
    if (this.ctx.verbose > 1) this.out += '\n>>> ';
    this.out += `NBT UDP PACKET(137): ${OPCODE_NAMES.get(opcode) ?? 'OPUNKNOWN'}`;
    if (response !== 0) this.out += `; ${rcode !== 0 ? 'NEGATIVE' : 'POSITIVE'}`;
    this.out += `; ${response !== 0 ? 'RESPONSE' : 'REQUEST'}; ${(nmFlags & 1) !== 0 ? 'BROADCAST' : 'UNICAST'}`;
    if (this.ctx.verbose < 2) return;
    this.out += `\nTrnID=0x${hex(transactionId, true)}\nOpCode=${opcode}\nNmFlags=0x${hex(nmFlags, true)}\nRcode=${rcode}\nQueryCount=${qdcount}\nAnswerCount=${ancount}\nAuthorityCount=${nscount}\nAddressRecCount=${arcount}\n`;
    let p: number | null = data + 12;
    const total = ancount + nscount + arcount;
    if (qdcount > 100 || total > 100) {
      this.out += 'Corrupt packet??\n';
      return;
    }
    try {
      if (qdcount !== 0) {
        this.out += 'QuestionRecords:\n';
        for (let i = 0; i < qdcount; i++) {
          p = this.fdata(p, '|Name=[n1]\nQuestionType=[rw]\nQuestionClass=[rw]\n#', maxbuf, false);
          if (p === null) return;
        }
      }
      if (total !== 0) {
        this.out += '\nResourceRecords:\n';
        for (let i = 0; i < total; i++) {
          p = this.fdata(p, 'Name=[n1]\n#', maxbuf, false);
          if (p === null) return;
          const restype = this.be(p, 2);
          p = this.fdata(p, 'ResType=[rw]\nResClass=[rw]\nTTL=[rU]\n', p + 8, false);
          if (p === null) return;
          const rdlen = this.be(p, 2);
          this.out += `ResourceLength=${rdlen}\nResourceData=\n`;
          p += 2;
          if (rdlen === 6) {
            p = this.fdata(p, 'AddrType=[rw]\nAddress=[b.b.b.b]\n', p + rdlen, false);
            if (p === null) return;
          } else if (restype === 0x21) {
            let numnames = this.u8(p);
            p = this.fdata(p, 'NumNames=[B]\n', p + 1, false);
            if (p === null) return;
            while (numnames !== 0) {
              p = this.fdata(p, 'Name=[n2]\t#', maxbuf, false);
              if (p === null) return;
              this.tcheck(p, 1);
              if (p >= maxbuf) return;
              const flags = this.u8(p);
              if ((flags & 0x80) !== 0) this.out += '<GROUP> ';
              switch (flags & 0x60) {
                case 0x00: this.out += 'B '; break;
                case 0x20: this.out += 'P '; break;
                case 0x40: this.out += 'M '; break;
                case 0x60: this.out += '_ '; break;
              }
              if ((flags & 0x10) !== 0) this.out += '<DEREGISTERING> ';
              if ((flags & 0x08) !== 0) this.out += '<CONFLICT> ';
              if ((flags & 0x04) !== 0) this.out += '<ACTIVE> ';
              if ((flags & 0x02) !== 0) this.out += '<PERMANENT> ';
              this.out += '\n';
              p += 2;
              numnames--;
            }
          } else {
            if (p >= maxbuf) return;
            this.smbDataPrint(p, Math.min(rdlen, length - (p - data)));
            p += rdlen;
          }
        }
      }
      if (p < maxbuf) this.fdata(p, 'AdditionalData:\n', maxbuf, false);
    } catch (error) {
      if (error instanceof LocalTruncation) {
        this.emitTruncation();
        return;
      }
      throw error;
    }
  }

  nbtUdp138(length: number): void {
    this.protocol = 'nbt_udp138';
    let maxbuf = length;
    if (maxbuf > this.bytes.length) maxbuf = this.bytes.length;
    if (maxbuf <= 0) return;
    this.startbuf = 0;
    if (this.ctx.verbose < 2) {
      this.out += 'NBT UDP PACKET(138)';
      return;
    }
    const data = this.fdata(0, '\n>>> NBT UDP PACKET(138) Res=[rw] ID=[rw] IP=[b.b.b.b] Port=[ru] Length=[ru] Res2=[rw]\nSourceName=[n1]\nDestName=[n1]\n#', maxbuf, false);
    if (data === null) return;
    if (data + 3 >= maxbuf) return;
    if (this.magicAt(data)) this.printSmb(data, maxbuf);
  }

  netbeui(control: number, length: number): void {
    this.protocol = 'netbeui';
    let maxbuf = length;
    if (maxbuf > this.bytes.length) maxbuf = this.bytes.length;
    const len = this.le(0, 2);
    const command = this.u8(4);
    let data2 = len;
    let isTruncated = false;
    if (data2 >= maxbuf) {
      data2 = maxbuf;
      isTruncated = true;
    }
    this.startbuf = 0;
    let data: number | null;
    if (this.ctx.verbose < 2) {
      this.out += 'NBF Packet: ';
      data = this.fdata(0, '[P5]#', maxbuf, false);
    } else {
      this.out += `\n>>> NBF Packet\nType=0x${hex(control, true)} `;
      data = this.fdata(0, 'Length=[u] Signature=[w] Command=[B]\n#', maxbuf, false);
    }
    if (data === null) return;
    const entry = command > 0x1f ? null : NETBEUI_COMMANDS[command];
    if (entry === null || entry.name === null) {
      data = this.fdata(data, this.ctx.verbose < 2 ? 'Unknown NBF Command#' : 'Unknown NBF Command\n', data2, false);
    } else if (this.ctx.verbose < 2) {
      this.out += entry.name;
      if (entry.nonverbose !== null) data = this.fdata(data, entry.nonverbose, data2, false);
    } else {
      this.out += `${entry.name}:\n`;
      if (entry.verbose !== null) data = this.fdata(data, entry.verbose, data2, false);
      else this.out += '\n';
    }
    if (this.ctx.verbose < 2) return;
    if (data === null) return;
    if (isTruncated) return;
    if (command !== 0x08 && command !== 0x09 && command !== 0x15 && command !== 0x16) return;
    if (data2 + 3 >= maxbuf) return;
    if (this.magicAt(data2)) {
      this.printSmb(data2, maxbuf);
      return;
    }
    for (let i = 0; i < 128; i++) {
      if (data2 + i + 3 >= maxbuf) break;
      if (this.magicAt(data2 + i)) {
        this.out += `found SMB packet at ${i}\n`;
        this.printSmb(data2 + i, maxbuf);
        break;
      }
    }
  }

  ipxNetbios(length: number): void {
    this.protocol = 'ipx_netbios';
    let maxbuf = length;
    if (maxbuf > this.bytes.length) maxbuf = this.bytes.length;
    this.startbuf = 0;
    let i: number;
    for (i = 0; i < 128; i++) {
      if (i + 4 > maxbuf) break;
      if (this.magicAt(i)) {
        this.fdata(0, '\n>>> IPX transport ', i, false);
        this.printSmb(i, maxbuf);
        break;
      }
    }
    if (i === 128) this.fdata(0, '\n>>> Unknown IPX ', maxbuf, false);
  }
}

function run(bytes: readonly number[], ctx: SmbContext, protocol: string, body: (printer: Printer) => void): string {
  const printer = new Printer(bytes, ctx, protocol);
  try {
    body(printer);
    return printer.out;
  } catch (error) {
    if (error instanceof Truncated) return `${printer.out} [|${printer.protocol}]`;
    throw error;
  }
}

export function nbtTcpText(bytes: readonly number[], length: number, ctx: SmbContext): string {
  return run(bytes, ctx, 'nbt_tcp', (printer) => printer.nbtTcp(length));
}

export function smbTcpText(bytes: readonly number[], length: number, ctx: SmbContext): string {
  return run(bytes, ctx, 'smb_tcp', (printer) => printer.smbTcp(length));
}

export function nbtUdp137Text(bytes: readonly number[], length: number, ctx: SmbContext): string {
  return run(bytes, ctx, 'nbt_udp137', (printer) => printer.nbtUdp137(length));
}

export function nbtUdp138Text(bytes: readonly number[], length: number, ctx: SmbContext): string {
  return run(bytes, ctx, 'nbt_udp138', (printer) => printer.nbtUdp138(length));
}

export function netbeuiText(control: number, bytes: readonly number[], length: number, ctx: SmbContext): string {
  return run(bytes, ctx, 'netbeui', (printer) => printer.netbeui(control, length));
}

export function ipxNetbiosText(bytes: readonly number[], length: number, ctx: SmbContext): string {
  return run(bytes, ctx, 'ipx_netbios', (printer) => printer.ipxNetbios(length));
}
