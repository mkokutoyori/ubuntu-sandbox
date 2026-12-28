import type { DrawnDevice } from '@/store/networkStore';
import { deviceTypeLabel } from '@/i18n';
import { useLocale } from '@/i18n/useLocale';
import { cn } from '@/lib/utils';
import { DeviceIcon } from './DeviceIcon';
import { centredOn, DEVICE_CARD, DEVICE_ICON_SIZE, DEVICE_LABEL } from './device-card';

export function ArrivingDeviceCard({ device }: { device: Pick<DrawnDevice, 'type' | 'x' | 'y'> & { readonly name?: string } }) {
  const { locale } = useLocale();
  return (
    <div
      data-arriving-device={device.type}
      aria-busy="true"
      className="absolute flex flex-col items-center gap-1 select-none pointer-events-none"
      style={centredOn(device)}
    >
      <div className={cn(DEVICE_CARD, 'border-white/20 opacity-70')}>
        <DeviceIcon type={device.type} size={DEVICE_ICON_SIZE} />
      </div>
      <div className={DEVICE_LABEL}>{device.name ?? deviceTypeLabel(device.type, locale)}</div>
    </div>
  );
}
