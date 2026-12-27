export interface CmdletHelpEntry {
  synopsis: string;
  description: string;
  syntax: string;
  examples?: string;
}

const syntaxSets = (...sets: readonly string[]): string => sets.join('\n\n    ');

export const CMDLET_HELP: Record<string, CmdletHelpEntry> = {
  'clear-host': {
    synopsis: 'Clears the display in the host program.',
    description: 'The Clear-Host cmdlet deletes the current text from the display, including commands and any output that might have accumulated.',
    syntax: 'Clear-Host [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Clear-Host\n    (Screen is cleared)',
  },
  'copy-item': {
    synopsis: 'Copies an item from one location to another.',
    description: 'The Copy-Item cmdlet copies an item from one location to another location in the same namespace.',
    syntax: 'Copy-Item [-Path] <String[]> [[-Destination] <String>] [-Recurse] [-Force] [-Filter <String>] [-Include <String[]>] [-Exclude <String[]>] [-LiteralPath <String[]>] [-PassThru] [-Container] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Copy-Item C:\\source.txt C:\\dest.txt',
  },
  'get-childitem': {
    synopsis: 'Gets the items and child items in one or more specified locations.',
    description: 'The Get-ChildItem cmdlet gets the items in one or more specified locations. If the item is a container, it gets the items inside the container.',
    syntax: 'Get-ChildItem [[-Path] <String[]>] [-Filter <String>] [-Include <String[]>] [-Exclude <String[]>] [-Recurse] [-Depth <UInt32>] [-Name] [-Directory] [-File] [-Hidden] [-System] [-Force] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-ChildItem C:\\',
  },
  'get-command': {
    synopsis: 'Gets all commands.',
    description: 'The Get-Command cmdlet gets all commands that are installed on the computer.',
    syntax: 'Get-Command [[-Name] <String[]>] [-CommandType <CommandTypes>] [-Module <String[]>] [-Noun <String>] [-Verb <String>] [-All] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-Command\n    (Lists all available commands)',
  },
  'get-content': {
    synopsis: 'Gets the content of the item at the specified location.',
    description: 'The Get-Content cmdlet gets the content of the item at the location specified by the path.',
    syntax: 'Get-Content [-Path] <String[]> [-TotalCount <Int64>] [-Tail <Int32>] [-Raw] [-AsByteStream] [-Stream <String>] [-Wait] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-Content C:\\file.txt',
  },
  'get-help': {
    synopsis: 'Displays information about Windows PowerShell commands and concepts.',
    description: 'The Get-Help cmdlet displays information about PowerShell concepts and commands.',
    syntax: 'Get-Help [[-Name] <String>] [-Full] [-Detailed] [-Examples] [-Online] [-Parameter <String>] [-Category <String>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-Help Get-Process',
  },
  'get-location': {
    synopsis: 'Gets information about the current working location or a location stack.',
    description: 'The Get-Location cmdlet gets an object that represents the current directory.',
    syntax: 'Get-Location [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-Location\n    Path\n    ----\n    C:\\Users\\User',
  },
  'get-netadapter': {
    synopsis: 'Gets the basic network adapter properties.',
    description: 'The Get-NetAdapter cmdlet gets the basic network adapter properties, including the name, interface description, interface index, and MAC address.',
    syntax: 'Get-NetAdapter [[-Name] <String[]>] [-Physical] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-NetAdapter',
  },
  'get-netipaddress': {
    synopsis: 'Gets the IP address configuration.',
    description: 'The Get-NetIPAddress cmdlet gets the IP address configuration for the specified interface.',
    syntax: 'Get-NetIPAddress [[-IPAddress] <String[]>] [-InterfaceAlias <String[]>] [-AddressFamily <AddressFamily>] [-PrefixLength <Byte>] [-AddressState <AddressState>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-NetIPAddress\n    (Lists all IP addresses)',
  },
  'new-netipaddress': {
    synopsis: 'Creates and configures an IP address.',
    description: 'The New-NetIPAddress cmdlet creates and configures an IP address and related settings.',
    syntax: 'New-NetIPAddress [-IPAddress] <String> -InterfaceAlias <String> -PrefixLength <Byte> [-DefaultGateway <String>] [-AddressFamily <AddressFamily>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> New-NetIPAddress -InterfaceAlias "Ethernet" -IPAddress 192.168.1.10 -PrefixLength 24',
  },
  'remove-netipaddress': {
    synopsis: 'Removes an IP address and its configuration.',
    description: 'The Remove-NetIPAddress cmdlet removes an IP address and its related settings.',
    syntax: 'Remove-NetIPAddress [[-IPAddress] <String[]>] [-InterfaceAlias <String[]>] [-AddressFamily <AddressFamily>] [-Confirm:$false] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Remove-NetIPAddress -IPAddress 192.168.1.10 -Confirm:$false',
  },
  'set-netipaddress': {
    synopsis: 'Modifies the configuration of an IP address.',
    description: 'The Set-NetIPAddress cmdlet modifies the configuration of an IP address.',
    syntax: 'Set-NetIPAddress [[-IPAddress] <String[]>] [-PrefixLength <Byte>] [-PrefixOrigin <PrefixOrigin>] [-SkipAsSource <Boolean>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Set-NetIPAddress -IPAddress 192.168.1.10 -PrefixLength 16',
  },
  'get-netipconfiguration': {
    synopsis: 'Gets IP network configuration.',
    description: 'The Get-NetIPConfiguration cmdlet gets network configuration including adapter, IP address, and DNS server information.',
    syntax: 'Get-NetIPConfiguration [[-InterfaceAlias] <String>] [-All] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-NetIPConfiguration',
  },
  'get-netroute': {
    synopsis: 'Gets the IP route information from the IP routing table.',
    description: 'The Get-NetRoute cmdlet gets the IP route information from the IP routing table.',
    syntax: 'Get-NetRoute [[-DestinationPrefix] <String[]>] [-InterfaceAlias <String[]>] [-NextHop <String[]>] [-RouteMetric <UInt16>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-NetRoute\n    (Lists routing table)',
  },
  'get-netprefixpolicy': {
    synopsis: 'Gets the prefix policy.',
    description: 'The Get-NetPrefixPolicy cmdlet gets the prefix policy. A computer uses a prefix policy to select source and destination addresses. A prefix policy establishes selection criteria based on the precedence of destination addresses and on labels that are attached to source addresses.',
    syntax: 'Get-NetPrefixPolicy [[-Prefix] <String[]>] [-Precedence <UInt32[]>] [-Label <UInt32[]>] [-CimSession <CimSession[]>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-NetPrefixPolicy\n\nEXAMPLE 2\n    PS> Get-NetPrefixPolicy -Precedence 1',
  },
  'new-netroute': {
    synopsis: 'Creates a route in the IP routing table.',
    description: 'The New-NetRoute cmdlet creates a route in the IP routing table.',
    syntax: 'New-NetRoute -DestinationPrefix <String> -InterfaceAlias <String> [-NextHop <String>] [-RouteMetric <UInt16>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> New-NetRoute -DestinationPrefix "10.0.0.0/8" -InterfaceAlias "Ethernet" -NextHop 192.168.1.1',
  },
  'remove-netroute': {
    synopsis: 'Removes IP routes from the IP routing table.',
    description: 'The Remove-NetRoute cmdlet removes IP routes from the IP routing table.',
    syntax: 'Remove-NetRoute [[-DestinationPrefix] <String[]>] [-InterfaceAlias <String[]>] [-NextHop <String[]>] [-Confirm:$false] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Remove-NetRoute -DestinationPrefix "10.0.0.0/8" -Confirm:$false',
  },
  'get-dnsclientserveraddress': {
    synopsis: 'Gets the DNS server IP addresses from the TCP/IP properties on an interface.',
    description: 'The Get-DnsClientServerAddress cmdlet gets the DNS server IP addresses from the TCP/IP properties on an interface.',
    syntax: 'Get-DnsClientServerAddress [[-InterfaceAlias] <String[]>] [-AddressFamily <AddressFamily>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-DnsClientServerAddress -InterfaceAlias "Ethernet"',
  },
  'set-dnsclientserveraddress': {
    synopsis: 'Sets the DNS server IP addresses for a network interface.',
    description: 'The Set-DnsClientServerAddress cmdlet sets one or more IP addresses for DNS servers associated with the specified interface.',
    syntax: 'Set-DnsClientServerAddress -InterfaceAlias <String> -ServerAddresses <String[]> [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Set-DnsClientServerAddress -InterfaceAlias "Ethernet" -ServerAddresses "8.8.8.8","8.8.4.4"',
  },
  'get-process': {
    synopsis: 'Gets the processes that are running on the local computer.',
    description: 'The Get-Process cmdlet gets the processes that are running on the local computer.',
    syntax: 'Get-Process [[-Name] <String[]>] [-Id <Int32[]>] [-ComputerName <String[]>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-Process\n    (Lists all processes)',
  },
  'stop-process': {
    synopsis: 'Stops one or more running processes.',
    description: 'The Stop-Process cmdlet stops one or more running processes.',
    syntax: 'Stop-Process [-Id] <Int32[]> [-Force] [<CommonParameters>]\nStop-Process -Name <String[]> [-Force] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Stop-Process -Name "notepad"',
  },
  'get-service': {
    synopsis: 'Gets the services on a local or remote computer.',
    description: 'The Get-Service cmdlet gets objects that represent the services on a local computer.',
    syntax: 'Get-Service [[-Name] <String[]>] [-DisplayName <String[]>] [-DependentServices] [-RequiredServices] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-Service\n    (Lists all services)',
  },
  'move-item': {
    synopsis: 'Moves an item from one location to another.',
    description: 'The Move-Item cmdlet moves an item from one location to another.',
    syntax: 'Move-Item [-Path] <String[]> [[-Destination] <String>] [-Force] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Move-Item C:\\source.txt C:\\dest.txt',
  },
  'new-item': {
    synopsis: 'Creates a new item.',
    description: 'The New-Item cmdlet creates a new item. The type of item that is created depends on the location.',
    syntax: 'New-Item [-Path] <String[]> [-ItemType <String>] [-Value <Object>] [-Force] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> New-Item -Path C:\\newdir -ItemType Directory',
  },
  'remove-item': {
    synopsis: 'Deletes the specified items.',
    description: 'The Remove-Item cmdlet deletes one or more items.',
    syntax: 'Remove-Item [-Path] <String[]> [-Recurse] [-Force] [-Filter <String>] [-Include <String[]>] [-Exclude <String[]>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Remove-Item C:\\oldfile.txt',
  },
  'rename-item': {
    synopsis: 'Renames an item in a PowerShell provider namespace.',
    description: 'The Rename-Item cmdlet changes the name of a specified item.',
    syntax: 'Rename-Item [-Path] <String> [-NewName] <String> [-Force] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Rename-Item -Path C:\\old.txt -NewName new.txt',
  },
  'set-content': {
    synopsis: 'Writes new content or replaces existing content in a file.',
    description: 'The Set-Content cmdlet is a string-processing cmdlet that writes new content or replaces existing content in a file.',
    syntax: 'Set-Content [-Path] <String[]> [-Value] <Object[]> [-Force] [-NoNewline] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Set-Content -Path C:\\file.txt -Value "Hello World"',
  },
  'set-location': {
    synopsis: 'Sets the current working location to a specified location.',
    description: 'The Set-Location cmdlet sets the working location to a specified location.',
    syntax: 'Set-Location [[-Path] <String>] [-LiteralPath <String>] [-PassThru] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Set-Location C:\\Windows',
  },
  'test-connection': {
    synopsis: 'Sends ICMP echo request packets (pings) to one or more computers.',
    description: 'The Test-Connection cmdlet sends Internet Control Message Protocol (ICMP) echo request packets to one or more remote computers.',
    syntax: 'Test-Connection [-ComputerName] <String[]> [-Count <Int32>] [-Delay <Int32>] [-Quiet] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Test-Connection -ComputerName 8.8.8.8',
  },
  'write-host': {
    synopsis: 'Writes customized output to a host.',
    description: 'The Write-Host cmdlet writes output to the host. It bypasses the output stream.',
    syntax: 'Write-Host [[-Object] <Object>] [-NoNewline] [-Separator <Object>] [-ForegroundColor <ConsoleColor>] [-BackgroundColor <ConsoleColor>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Write-Host "Hello World" -ForegroundColor Green',
  },
  'write-output': {
    synopsis: 'Sends the specified objects to the next command in the pipeline.',
    description: 'The Write-Output cmdlet sends the specified objects to the next command in the pipeline.',
    syntax: 'Write-Output [-InputObject] <PSObject[]> [-NoEnumerate] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Write-Output "Hello"',
  },
  'get-disk': {
    synopsis: 'Gets one or more disks visible to the operating system.',
    description: 'The Get-Disk cmdlet gets one or more disks visible to the operating system.',
    syntax: 'Get-Disk [[-Number] <UInt32[]>] [-FriendlyName <String[]>] [-SerialNumber <String[]>] [-UniqueId <String[]>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-Disk\n    (Lists all disks)',
  },
  'get-volume': {
    synopsis: 'Gets the specified Volume object, or all Volume objects if no filter is specified.',
    description: 'The Get-Volume cmdlet returns a list of all available volumes.',
    syntax: 'Get-Volume [[-DriveLetter] <Char[]>] [-FileSystemLabel <String[]>] [-FileSystem <String[]>] [<CommonParameters>]',
    examples: 'EXAMPLE 1\n    PS> Get-Volume\n    (Lists all volumes)',
  },
  'add-localgroupmember': {
    synopsis: 'Adds members to a local group.',
    description: 'The Add-LocalGroupMember cmdlet adds users or groups to a local security group.',
    syntax: syntaxSets(
      'Add-LocalGroupMember [-Group] <LocalGroup> [-Member] <LocalPrincipal[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Add-LocalGroupMember [-Member] <LocalPrincipal[]> [-Name] <String> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Add-LocalGroupMember [-Member] <LocalPrincipal[]> [-SID] <SecurityIdentifier> [-WhatIf] [-Confirm] [<CommonParameters>]',
    ),
  },
  'disable-localuser': {
    synopsis: 'Disables a local user account.',
    description: 'The Disable-LocalUser cmdlet disables local user accounts.',
    syntax: syntaxSets(
      'Disable-LocalUser [-InputObject] <LocalUser[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Disable-LocalUser [-Name] <String[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Disable-LocalUser [-SID] <SecurityIdentifier[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
    ),
  },
  'enable-localuser': {
    synopsis: 'Enables a local user account.',
    description: 'The Enable-LocalUser cmdlet enables local user accounts.',
    syntax: syntaxSets(
      'Enable-LocalUser [-InputObject] <LocalUser[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Enable-LocalUser [-Name] <String[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Enable-LocalUser [-SID] <SecurityIdentifier[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
    ),
  },
  'get-localgroup': {
    synopsis: 'Gets the local security groups.',
    description: 'The Get-LocalGroup cmdlet gets local security groups in Security Account Manager.',
    syntax: syntaxSets(
      'Get-LocalGroup [[-Name] <String[]>] [<CommonParameters>]',
      'Get-LocalGroup [[-SID] <SecurityIdentifier[]>] [<CommonParameters>]',
    ),
  },
  'get-localgroupmember': {
    synopsis: 'Gets members from a local group.',
    description: 'The Get-LocalGroupMember cmdlet gets members from a local group.',
    syntax: syntaxSets(
      'Get-LocalGroupMember [[-Member] <String>] [-Name] <String> [<CommonParameters>]',
      'Get-LocalGroupMember [-Group] <LocalGroup> [[-Member] <String>] [<CommonParameters>]',
      'Get-LocalGroupMember [[-Member] <String>] [-SID] <SecurityIdentifier> [<CommonParameters>]',
    ),
  },
  'get-localuser': {
    synopsis: 'Gets local user accounts.',
    description: 'The Get-LocalUser cmdlet gets local user accounts.',
    syntax: syntaxSets(
      'Get-LocalUser [[-Name] <String[]>] [<CommonParameters>]',
      'Get-LocalUser [[-SID] <SecurityIdentifier[]>] [<CommonParameters>]',
    ),
    examples: 'EXAMPLE 1\n    PS> Get-LocalUser\n    (Lists all local users)',
  },
  'new-localgroup': {
    synopsis: 'Creates a local security group.',
    description: 'The New-LocalGroup cmdlet creates a local security group in the Security Account Manager.',
    syntax: syntaxSets(
      'New-LocalGroup [-Description <String>] [-Name] <String> [-WhatIf] [-Confirm] [<CommonParameters>]',
    ),
  },
  'new-localuser': {
    synopsis: 'Creates a local user account.',
    description: 'The New-LocalUser cmdlet creates a local user account.',
    syntax: syntaxSets(
      'New-LocalUser [-AccountExpires <DateTime>] [-AccountNeverExpires] [-Description <String>] [-Disabled] [-FullName <String>] [-Name] <String> -Password <SecureString> [-PasswordNeverExpires] [-UserMayNotChangePassword] [-WhatIf] [-Confirm] [<CommonParameters>]',
      'New-LocalUser [-AccountExpires <DateTime>] [-AccountNeverExpires] [-Description <String>] [-Disabled] [-FullName <String>] [-Name] <String> [-NoPassword] [-UserMayNotChangePassword] [-WhatIf] [-Confirm] [<CommonParameters>]',
    ),
  },
  'remove-localgroup': {
    synopsis: 'Deletes local security groups.',
    description: 'The Remove-LocalGroup cmdlet deletes local security groups.',
    syntax: syntaxSets(
      'Remove-LocalGroup [-InputObject] <LocalGroup[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Remove-LocalGroup [-Name] <String[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Remove-LocalGroup [-SID] <SecurityIdentifier[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
    ),
  },
  'remove-localgroupmember': {
    synopsis: 'Removes members from a local group.',
    description: 'The Remove-LocalGroupMember cmdlet removes users or groups from a local group.',
    syntax: syntaxSets(
      'Remove-LocalGroupMember [-Group] <LocalGroup> [-Member] <LocalPrincipal[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Remove-LocalGroupMember [-Member] <LocalPrincipal[]> [-Name] <String> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Remove-LocalGroupMember [-Member] <LocalPrincipal[]> [-SID] <SecurityIdentifier> [-WhatIf] [-Confirm] [<CommonParameters>]',
    ),
  },
  'remove-localuser': {
    synopsis: 'Deletes local user accounts.',
    description: 'The Remove-LocalUser cmdlet deletes local user accounts.',
    syntax: syntaxSets(
      'Remove-LocalUser [-InputObject] <LocalUser[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Remove-LocalUser [-Name] <String[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Remove-LocalUser [-SID] <SecurityIdentifier[]> [-WhatIf] [-Confirm] [<CommonParameters>]',
    ),
  },
  'rename-localgroup': {
    synopsis: 'Renames a local security group.',
    description: 'The Rename-LocalGroup cmdlet renames a local security group.',
    syntax: syntaxSets(
      'Rename-LocalGroup [-InputObject] <LocalGroup> [-NewName] <String> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Rename-LocalGroup [-Name] <String> [-NewName] <String> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Rename-LocalGroup [-NewName] <String> [-SID] <SecurityIdentifier> [-WhatIf] [-Confirm] [<CommonParameters>]',
    ),
  },
  'rename-localuser': {
    synopsis: 'Renames a local user account.',
    description: 'The Rename-LocalUser cmdlet renames a local user account.',
    syntax: syntaxSets(
      'Rename-LocalUser [-InputObject] <LocalUser> [-NewName] <String> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Rename-LocalUser [-Name] <String> [-NewName] <String> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Rename-LocalUser [-NewName] <String> [-SID] <SecurityIdentifier> [-WhatIf] [-Confirm] [<CommonParameters>]',
    ),
  },
  'set-localgroup': {
    synopsis: 'Changes a local security group.',
    description: 'The Set-LocalGroup cmdlet changes a local security group.',
    syntax: syntaxSets(
      'Set-LocalGroup -Description <String> [-InputObject] <LocalGroup> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Set-LocalGroup -Description <String> [-Name] <String> [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Set-LocalGroup -Description <String> [-SID] <SecurityIdentifier> [-WhatIf] [-Confirm] [<CommonParameters>]',
    ),
  },
  'set-localuser': {
    synopsis: 'Modifies a local user account.',
    description: 'The Set-LocalUser cmdlet modifies a local user account.',
    syntax: syntaxSets(
      'Set-LocalUser [-AccountExpires <DateTime>] [-AccountNeverExpires] [-Description <String>] [-FullName <String>] [-Name] <String> [-Password <SecureString>] [-PasswordNeverExpires <Boolean>] [-UserMayChangePassword <Boolean>] [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Set-LocalUser [-AccountExpires <DateTime>] [-AccountNeverExpires] [-Description <String>] [-FullName <String>] [-InputObject] <LocalUser> [-Password <SecureString>] [-PasswordNeverExpires <Boolean>] [-UserMayChangePassword <Boolean>] [-WhatIf] [-Confirm] [<CommonParameters>]',
      'Set-LocalUser [-AccountExpires <DateTime>] [-AccountNeverExpires] [-Description <String>] [-FullName <String>] [-Password <SecureString>] [-PasswordNeverExpires <Boolean>] [-SID] <SecurityIdentifier> [-UserMayChangePassword <Boolean>] [-WhatIf] [-Confirm] [<CommonParameters>]',
    ),
  },
};

export function helpFor(name: string): CmdletHelpEntry | undefined {
  return CMDLET_HELP[name.toLowerCase().replace(/^["']|["']$/g, '')];
}
