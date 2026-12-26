export const INVENTORY = 'C:\\Administration';
export const LISTENING_PORTS = 'Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique';
export const ENABLED_RULES = 'Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object';
