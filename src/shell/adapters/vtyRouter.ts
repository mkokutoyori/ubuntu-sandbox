import type { Equipment } from '@/network';

export const isRouter = (device: Equipment): boolean => device.getType().startsWith('router');
