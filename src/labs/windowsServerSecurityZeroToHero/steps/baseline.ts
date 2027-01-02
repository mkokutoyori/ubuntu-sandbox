export const INVENTORY = 'C:\\Administration';
export const LISTENING_PORTS = `${INVENTORY}\\ports.ps1`;
export const LISTENING_PORTS_SCRIPT = 'Get-NetTCPConnection -State Listen | ForEach-Object { if ($_.LocalPort -lt 49152) { $_.LocalPort } else { (Get-Process -Id $_.OwningProcess).ProcessName } } | Sort-Object -Unique';
export const ENABLED_RULES = 'Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object';
