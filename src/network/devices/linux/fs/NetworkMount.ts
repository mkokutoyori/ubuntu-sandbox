const NETWORK_FILESYSTEMS: ReadonlySet<string> = new Set([
  'afs', 'ceph', 'cifs', 'smb3', 'smbfs', 'sshfs', 'ncpfs', 'ncp', 'nfs', 'nfs4',
  'gfs', 'gfs2', 'glusterfs', 'pvfs2', 'ocfs2', 'lustre', 'davfs',
]);

export function fstypeIsNetwork(fstype: string): boolean {
  return NETWORK_FILESYSTEMS.has(fstype.startsWith('fuse.') ? fstype.slice('fuse.'.length) : fstype);
}

export function mountIsNetwork(fstype: string, options: readonly string[]): boolean {
  return options.includes('_netdev') || fstypeIsNetwork(fstype);
}
