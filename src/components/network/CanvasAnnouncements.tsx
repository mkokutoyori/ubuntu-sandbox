import { useEffect, useRef, useState } from 'react';
import { useLocale } from '@/i18n/useLocale';
import { useNetworkStore } from '@/store/networkStore';

export function CanvasAnnouncements() {
  const { t } = useLocale();
  const { getDevices, connections, selectedDeviceId, selectedConnectionId } = useNetworkStore();
  const devices = getDevices();
  const [announcement, setAnnouncement] = useState('');
  const prevDeviceCount = useRef(devices.length);
  const prevConnectionCount = useRef(connections.length);
  const prevSelectedDeviceId = useRef(selectedDeviceId);
  const prevSelectedConnectionId = useRef(selectedConnectionId);

  useEffect(() => {
    if (devices.length > prevDeviceCount.current) {
      const added = devices[devices.length - 1];
      setAnnouncement(added ? t('canvas.deviceAdded', { name: added.name }) : t('canvas.anyDeviceAdded'));
    } else if (devices.length < prevDeviceCount.current) {
      setAnnouncement(t('canvas.deviceRemoved'));
    } else if (connections.length > prevConnectionCount.current) {
      setAnnouncement(t('canvas.connected'));
    } else if (connections.length < prevConnectionCount.current) {
      setAnnouncement(t('canvas.connectionRemoved'));
    } else if (selectedDeviceId && selectedDeviceId !== prevSelectedDeviceId.current) {
      const selected = devices.find(d => d.id === selectedDeviceId);
      if (selected) setAnnouncement(t('canvas.deviceSelected', { name: selected.name }));
    } else if (selectedConnectionId && selectedConnectionId !== prevSelectedConnectionId.current) {
      setAnnouncement(t('canvas.connectionSelected'));
    }
    prevDeviceCount.current = devices.length;
    prevConnectionCount.current = connections.length;
    prevSelectedDeviceId.current = selectedDeviceId;
    prevSelectedConnectionId.current = selectedConnectionId;
  }, [devices, connections.length, selectedDeviceId, selectedConnectionId, t]);

  return <div role="status" aria-live="polite" className="sr-only">{announcement}</div>;
}
