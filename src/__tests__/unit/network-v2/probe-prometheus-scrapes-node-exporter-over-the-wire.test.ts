/**
 * Prometheus text exposition format 0.0.4, the HTTP API v1 (`/api/v1/query`, `/api/v1/targets`) and the Alertmanager API v2
 * (`/api/v2/alerts`): node_exporter serves /metrics from the machine's own /proc, prometheus scrapes its static_configs targets
 * over real TCP frames and answers instant selectors, alertmanager keeps the alerts posted to it.
 *
 * Measured on the base: `systemctl start node_exporter|prometheus|alertmanager` failed (unit not found), so 5 of 6 cases fall;
 * the witness (nginx on the same lab answers a curl from the other host) passes either way and proves the lab is sound.
 * An expression the engine cannot evaluate (rate(), sum()) is refused with bad_data instead of answered wrongly.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function lab() {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const target = new LinuxServer('linux-server', 'TARGET', 0, 0);
  const monitor = new LinuxServer('linux-server', 'MON', 0, 0);
  new Cable('1').connect(target.getPorts()[0], sw.getPorts()[0]);
  new Cable('2').connect(monitor.getPorts()[0], sw.getPorts()[1]);
  target.getPorts()[0].configureIP(new IPAddress('10.0.0.10'), new SubnetMask('255.255.255.0'));
  monitor.getPorts()[0].configureIP(new IPAddress('10.0.0.50'), new SubnetMask('255.255.255.0'));
  return { target, monitor };
}

const CONFIG = 'global:\n  scrape_interval: 15s\nscrape_configs:\n  - job_name: node\n    static_configs:\n      - targets: ["10.0.0.10:9100"]\n';

describe('Prometheus stack', () => {
  it('witness: a web server on the lab answers the other host', async () => {
    const { target, monitor } = await lab();
    await target.executeCommand('systemctl start nginx');
    expect(await monitor.executeCommand('curl -s -o /dev/null -w "%{http_code}" http://10.0.0.10/')).toBe('200');
  });

  it('node_exporter exposes machine metrics in the text format', async () => {
    const { target, monitor } = await lab();
    await target.executeCommand('systemctl start node_exporter');
    const out = await monitor.executeCommand('curl -s http://10.0.0.10:9100/metrics');
    expect(out).toContain('# TYPE node_cpu_seconds_total counter');
    expect(out).toMatch(/node_memory_MemTotal_bytes \d+/);
    expect(out).toContain('node_uname_info{nodename="TARGET"');
  });

  it('prometheus scrapes the exporter over the network and answers up', async () => {
    const { target, monitor } = await lab();
    await target.executeCommand('systemctl start node_exporter');
    await monitor.executeCommand('mkdir -p /etc/prometheus');
    await monitor.executeCommand(`cat > /etc/prometheus/prometheus.yml <<'EOF'\n${CONFIG}EOF`);
    await monitor.executeCommand('systemctl start prometheus');
    const up = await monitor.executeCommand('curl -s "http://localhost:9090/api/v1/query?query=up%7Bjob%3D%22node%22%7D"');
    expect(JSON.parse(up).data.result[0].value[1]).toBe('1');
    const memory = JSON.parse(await monitor.executeCommand('curl -s "http://localhost:9090/api/v1/query?query=node_memory_MemTotal_bytes"'));
    expect(memory.data.result[0].metric.instance).toBe('10.0.0.10:9100');
  });

  it('reports up 0 once the target stops, and refuses expressions it cannot evaluate', async () => {
    const { target, monitor } = await lab();
    await target.executeCommand('systemctl start node_exporter');
    await monitor.executeCommand('mkdir -p /etc/prometheus');
    await monitor.executeCommand(`cat > /etc/prometheus/prometheus.yml <<'EOF'\n${CONFIG.replace('15s', '1s')}EOF`);
    await monitor.executeCommand('systemctl start prometheus');
    await target.executeCommand('systemctl stop node_exporter');
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const up = JSON.parse(await monitor.executeCommand('curl -s "http://localhost:9090/api/v1/query?query=up"'));
    expect(up.data.result.find((s: { metric: { job: string } }) => s.metric.job === 'node').value[1]).toBe('0');
    const refused = JSON.parse(await monitor.executeCommand('curl -s "http://localhost:9090/api/v1/query?query=rate(up%5B5m%5D)"'));
    expect(refused.errorType).toBe('bad_data');
  });

  it('alertmanager lists the alerts posted to it', async () => {
    const { monitor } = await lab();
    await monitor.executeCommand('systemctl start alertmanager');
    expect(await monitor.executeCommand('curl -s http://localhost:9093/api/v2/alerts')).toBe('[]');
    await monitor.executeCommand(`curl -s -X POST -H 'Content-Type: application/json' -d '[{"labels":{"alertname":"InstanceDown"}}]' http://localhost:9093/api/v2/alerts`);
    expect(await monitor.executeCommand('curl -s http://localhost:9093/api/v2/alerts')).toContain('InstanceDown');
  });

  it('envoy answers its admin interface on 15000', async () => {
    const { target, monitor } = await lab();
    await target.executeCommand('systemctl start envoy');
    const info = JSON.parse(await monitor.executeCommand('curl -s http://10.0.0.10:15000/server_info'));
    expect(info.state).toBe('LIVE');
    expect(await monitor.executeCommand('curl -s http://10.0.0.10:15000/ready')).toContain('LIVE');
  });
});
