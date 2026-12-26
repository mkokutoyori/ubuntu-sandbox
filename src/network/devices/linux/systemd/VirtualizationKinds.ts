const VM_TECHNOLOGIES: readonly string[] = [
  'kvm', 'amazon', 'qemu', 'bochs', 'xen', 'uml', 'vmware', 'oracle', 'microsoft', 'zvm', 'parallels', 'bhyve', 'qnx', 'acrn', 'powervm', 'vm-other',
];
const CONTAINER_TECHNOLOGIES: readonly string[] = [
  'systemd-nspawn', 'lxc-libvirt', 'lxc', 'openvz', 'docker', 'podman', 'rkt', 'wsl', 'proot', 'pouch', 'container-other',
];

export const NO_VIRTUALIZATION = 'none';
export const VIRTUALIZATION_KINDS: readonly string[] = [NO_VIRTUALIZATION, ...VM_TECHNOLOGIES, ...CONTAINER_TECHNOLOGIES];

export const isVmTechnology = (technology: string): boolean => VM_TECHNOLOGIES.includes(technology);
export const isContainerTechnology = (technology: string): boolean => CONTAINER_TECHNOLOGIES.includes(technology);
