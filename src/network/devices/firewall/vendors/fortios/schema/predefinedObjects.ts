import type { PredefinedSeed } from './absentSwitch';

export const PREDEFINED_OBJECT_SEEDS: Readonly<Record<string, Readonly<Record<string, PredefinedSeed>>>> = {
 "firewall schedule recurring": {
  "always": { "settings": { "day": ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] } },
  "none": {},
  "default-darrp-optimize": { "settings": { "start": ["01:00"], "end": ["01:30"], "day": ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] } }
 },
 "firewall address": {
  "EMS_ALL_UNKNOWN_CLIENTS": { "settings": { "type": ["dynamic"], "sub-type": ["ems-tag"] } },
  "EMS_ALL_UNMANAGEABLE_CLIENTS": { "settings": { "type": ["dynamic"], "sub-type": ["ems-tag"] } },
  "none": {
   "settings": {
    "uuid": [
     "0210369a-f22d-51f1-9af3-edecf89ac87d"
    ],
    "type": [
     "ipmask"
    ],
    "comment": [
     ""
    ],
    "associated-interface": [
     ""
    ],
    "color": [
     "0"
    ],
    "allow-routing": [
     "disable"
    ],
    "fabric-object": [
     "disable"
    ],
    "subnet": [
     "0.0.0.0",
     "255.255.255.255"
    ]
   },
   "children": {}
  },
  "login.microsoftonline.com": {
   "settings": {
    "uuid": [
     "021124e2-f22d-51f1-4d33-02d5ea40a1e1"
    ],
    "type": [
     "fqdn"
    ],
    "comment": [
     ""
    ],
    "associated-interface": [
     ""
    ],
    "color": [
     "0"
    ],
    "allow-routing": [
     "disable"
    ],
    "fabric-object": [
     "disable"
    ],
    "fqdn": [
     "login.microsoftonline.com"
    ],
    "cache-ttl": [
     "0"
    ]
   },
   "children": {}
  },
  "login.microsoft.com": {
   "settings": {
    "uuid": [
     "02119706-f22d-51f1-0ae1-89b32fbc863d"
    ],
    "type": [
     "fqdn"
    ],
    "comment": [
     ""
    ],
    "associated-interface": [
     ""
    ],
    "color": [
     "0"
    ],
    "allow-routing": [
     "disable"
    ],
    "fabric-object": [
     "disable"
    ],
    "fqdn": [
     "login.microsoft.com"
    ],
    "cache-ttl": [
     "0"
    ]
   },
   "children": {}
  },
  "login.windows.net": {
   "settings": {
    "uuid": [
     "0211d860-f22d-51f1-8960-82633743415d"
    ],
    "type": [
     "fqdn"
    ],
    "comment": [
     ""
    ],
    "associated-interface": [
     ""
    ],
    "color": [
     "0"
    ],
    "allow-routing": [
     "disable"
    ],
    "fabric-object": [
     "disable"
    ],
    "fqdn": [
     "login.windows.net"
    ],
    "cache-ttl": [
     "0"
    ]
   },
   "children": {}
  },
  "gmail.com": {
   "settings": {
    "uuid": [
     "02121a8c-f22d-51f1-cb79-bb8d0a1db728"
    ],
    "type": [
     "fqdn"
    ],
    "comment": [
     ""
    ],
    "associated-interface": [
     ""
    ],
    "color": [
     "0"
    ],
    "allow-routing": [
     "disable"
    ],
    "fabric-object": [
     "disable"
    ],
    "fqdn": [
     "gmail.com"
    ],
    "cache-ttl": [
     "0"
    ]
   },
   "children": {}
  },
  "wildcard.google.com": {
   "settings": {
    "uuid": [
     "02126dca-f22d-51f1-0139-d4286cb54649"
    ],
    "type": [
     "fqdn"
    ],
    "comment": [
     ""
    ],
    "associated-interface": [
     ""
    ],
    "color": [
     "0"
    ],
    "allow-routing": [
     "disable"
    ],
    "fabric-object": [
     "disable"
    ],
    "fqdn": [
     "*.google.com"
    ],
    "cache-ttl": [
     "0"
    ]
   },
   "children": {}
  },
  "wildcard.dropbox.com": {
   "settings": {
    "uuid": [
     "0212b014-f22d-51f1-6314-7fe552de4174"
    ],
    "type": [
     "fqdn"
    ],
    "comment": [
     ""
    ],
    "associated-interface": [
     ""
    ],
    "color": [
     "0"
    ],
    "allow-routing": [
     "disable"
    ],
    "fabric-object": [
     "disable"
    ],
    "fqdn": [
     "*.dropbox.com"
    ],
    "cache-ttl": [
     "0"
    ]
   },
   "children": {}
  },
  "all": {
   "settings": {
    "uuid": [
     "05223bc6-f22d-51f1-9657-98075cb31a07"
    ],
    "type": [
     "ipmask"
    ],
    "comment": [
     ""
    ],
    "associated-interface": [
     ""
    ],
    "color": [
     "0"
    ],
    "allow-routing": [
     "disable"
    ],
    "fabric-object": [
     "disable"
    ],
    "subnet": [
     "0.0.0.0",
     "0.0.0.0"
    ]
   },
   "children": {}
  },
  "FIREWALL_AUTH_PORTAL_ADDRESS": {
   "settings": {
    "uuid": [
     "052256a6-f22d-51f1-8983-836e74b5f159"
    ],
    "type": [
     "ipmask"
    ],
    "comment": [
     ""
    ],
    "associated-interface": [
     ""
    ],
    "color": [
     "0"
    ],
    "allow-routing": [
     "disable"
    ],
    "fabric-object": [
     "disable"
    ],
    "subnet": [
     "0.0.0.0",
     "0.0.0.0"
    ]
   },
   "children": {}
  },
  "FABRIC_DEVICE": {
   "settings": {
    "uuid": [
     "052266e6-f22d-51f1-470f-e0c0de391a77"
    ],
    "type": [
     "ipmask"
    ],
    "comment": [
     "IPv4 addresses of Fabric Devices."
    ],
    "associated-interface": [
     ""
    ],
    "color": [
     "0"
    ],
    "fabric-object": [
     "disable"
    ],
    "subnet": [
     "0.0.0.0",
     "0.0.0.0"
    ]
   },
   "children": {}
  },
  "SSLVPN_TUNNEL_ADDR1": {
   "settings": {
    "uuid": [
     "053026a0-f22d-51f1-05fe-ebf5b6823bab"
    ],
    "type": [
     "iprange"
    ],
    "comment": [
     ""
    ],
    "color": [
     "0"
    ],
    "fabric-object": [
     "disable"
    ],
    "start-ip": [
     "10.212.134.200"
    ],
    "end-ip": [
     "10.212.134.210"
    ]
   },
   "children": {}
  }
 },
 "firewall address6": {
  "SSLVPN_TUNNEL_IPv6_ADDR1": {
   "settings": {
    "uuid": [
     "0530437e-f22d-51f1-d7d3-2addea1fc1c7"
    ],
    "type": [
     "ipprefix"
    ],
    "ip6": [
     "fdff:ffff::/120"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ],
    "fabric-object": [
     "disable"
    ]
   },
   "children": {}
  },
  "all": {
   "settings": {
    "uuid": [
     "0214dae2-f22d-51f1-da53-52dd8f263b38"
    ],
    "type": [
     "ipprefix"
    ],
    "ip6": [
     "::/0"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ],
    "fabric-object": [
     "disable"
    ]
   },
   "children": {}
  },
  "none": {
   "settings": {
    "uuid": [
     "02154fae-f22d-51f1-47ce-cde2fca67481"
    ],
    "type": [
     "ipprefix"
    ],
    "ip6": [
     "::/128"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ],
    "fabric-object": [
     "disable"
    ]
   },
   "children": {}
  }
 },
 "firewall addrgrp": {
  "G Suite": {
   "settings": {
    "type": [
     "default"
    ],
    "category": [
     "default"
    ],
    "member": [
     "gmail.com",
     "wildcard.google.com"
    ],
    "comment": [
     ""
    ],
    "uuid": [
     "02131b94-f22d-51f1-77b1-260b6f72eed2"
    ],
    "exclude": [
     "disable"
    ],
    "color": [
     "0"
    ],
    "fabric-object": [
     "disable"
    ]
   },
   "children": {}
  },
  "Microsoft Office 365": {
   "settings": {
    "type": [
     "default"
    ],
    "category": [
     "default"
    ],
    "member": [
     "login.microsoftonline.com",
     "login.microsoft.com",
     "login.windows.net"
    ],
    "comment": [
     ""
    ],
    "uuid": [
     "02142d68-f22d-51f1-9c33-a0281b9ac080"
    ],
    "exclude": [
     "disable"
    ],
    "color": [
     "0"
    ],
    "fabric-object": [
     "disable"
    ]
   },
   "children": {}
  }
 },
 "firewall wildcard-fqdn custom": {
  "adobe": {
   "settings": {
    "uuid": [
     "0262a600-f22d-51f1-011c-8a7d6a64733a"
    ],
    "wildcard-fqdn": [
     "*.adobe.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "Adobe Login": {
   "settings": {
    "uuid": [
     "0262da12-f22d-51f1-4911-21e577a01c34"
    ],
    "wildcard-fqdn": [
     "*.adobelogin.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "android": {
   "settings": {
    "uuid": [
     "0262e700-f22d-51f1-8a20-e4bf84f7a7b9"
    ],
    "wildcard-fqdn": [
     "*.android.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "apple": {
   "settings": {
    "uuid": [
     "0262ee94-f22d-51f1-6657-1aedccb5ee9a"
    ],
    "wildcard-fqdn": [
     "*.apple.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "appstore": {
   "settings": {
    "uuid": [
     "0262f772-f22d-51f1-a126-f0b7e5521aee"
    ],
    "wildcard-fqdn": [
     "*.appstore.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "auth.gfx.ms": {
   "settings": {
    "uuid": [
     "0262fcfe-f22d-51f1-f45a-5cb70a92135e"
    ],
    "wildcard-fqdn": [
     "*.auth.gfx.ms"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "citrix": {
   "settings": {
    "uuid": [
     "02630262-f22d-51f1-5d63-f79bdcef17e8"
    ],
    "wildcard-fqdn": [
     "*.citrixonline.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "dropbox.com": {
   "settings": {
    "uuid": [
     "02630b9a-f22d-51f1-212c-412a39e7f1f8"
    ],
    "wildcard-fqdn": [
     "*.dropbox.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "eease": {
   "settings": {
    "uuid": [
     "02631428-f22d-51f1-732a-2b01b9136568"
    ],
    "wildcard-fqdn": [
     "*.eease.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "firefox update server": {
   "settings": {
    "uuid": [
     "026319be-f22d-51f1-2cfb-52c9e2c68274"
    ],
    "wildcard-fqdn": [
     "aus*.mozilla.org"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "fortinet": {
   "settings": {
    "uuid": [
     "02631ef0-f22d-51f1-005b-b5793b47313e"
    ],
    "wildcard-fqdn": [
     "*.fortinet.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "googleapis.com": {
   "settings": {
    "uuid": [
     "02632652-f22d-51f1-c082-3f862442c719"
    ],
    "wildcard-fqdn": [
     "*.googleapis.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "google-drive": {
   "settings": {
    "uuid": [
     "02632ba2-f22d-51f1-04f4-b275ee7f51bd"
    ],
    "wildcard-fqdn": [
     "*drive.google.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "google-play2": {
   "settings": {
    "uuid": [
     "02635942-f22d-51f1-e4c3-4822bb709bd7"
    ],
    "wildcard-fqdn": [
     "*.ggpht.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "google-play3": {
   "settings": {
    "uuid": [
     "02636b12-f22d-51f1-f14d-83cb31e0a460"
    ],
    "wildcard-fqdn": [
     "*.books.google.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "Gotomeeting": {
   "settings": {
    "uuid": [
     "026375b2-f22d-51f1-6c0b-30f17009d95b"
    ],
    "wildcard-fqdn": [
     "*.gotomeeting.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "icloud": {
   "settings": {
    "uuid": [
     "026390c4-f22d-51f1-e75a-d4b8a716a165"
    ],
    "wildcard-fqdn": [
     "*.icloud.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "itunes": {
   "settings": {
    "uuid": [
     "0263c576-f22d-51f1-5d53-15d92d411374"
    ],
    "wildcard-fqdn": [
     "*itunes.apple.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "microsoft": {
   "settings": {
    "uuid": [
     "0263d2d2-f22d-51f1-f0be-f6ec4bcab636"
    ],
    "wildcard-fqdn": [
     "*.microsoft.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "skype": {
   "settings": {
    "uuid": [
     "0263d98a-f22d-51f1-f1ec-92f20801d9e1"
    ],
    "wildcard-fqdn": [
     "*.messenger.live.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "softwareupdate.vmware.com": {
   "settings": {
    "uuid": [
     "0263e088-f22d-51f1-09dc-0ccdad600405"
    ],
    "wildcard-fqdn": [
     "*.softwareupdate.vmware.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "verisign": {
   "settings": {
    "uuid": [
     "0263e902-f22d-51f1-2497-de3a6f498875"
    ],
    "wildcard-fqdn": [
     "*.verisign.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "Windows update 2": {
   "settings": {
    "uuid": [
     "0263eec0-f22d-51f1-2297-624e5ae9d987"
    ],
    "wildcard-fqdn": [
     "*.windowsupdate.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "live.com": {
   "settings": {
    "uuid": [
     "0263f690-f22d-51f1-9804-3230b36ca17b"
    ],
    "wildcard-fqdn": [
     "*.live.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "google-play": {
   "settings": {
    "uuid": [
     "0263fdb6-f22d-51f1-cf33-f2bae71cabc1"
    ],
    "wildcard-fqdn": [
     "*play.google.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "update.microsoft.com": {
   "settings": {
    "uuid": [
     "02640536-f22d-51f1-fe7c-7d0180e34c29"
    ],
    "wildcard-fqdn": [
     "*update.microsoft.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "swscan.apple.com": {
   "settings": {
    "uuid": [
     "02640d1a-f22d-51f1-00f6-758f542e045b"
    ],
    "wildcard-fqdn": [
     "*swscan.apple.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "autoupdate.opera.com": {
   "settings": {
    "uuid": [
     "026413fa-f22d-51f1-6051-87febb4dfc00"
    ],
    "wildcard-fqdn": [
     "*autoupdate.opera.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "cdn-apple": {
   "settings": {
    "uuid": [
     "02641abc-f22d-51f1-6827-ae451d632a98"
    ],
    "wildcard-fqdn": [
     "*.cdn-apple.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  },
  "mzstatic-apple": {
   "settings": {
    "uuid": [
     "026423cc-f22d-51f1-dbc8-51314324c4e0"
    ],
    "wildcard-fqdn": [
     "*.mzstatic.com"
    ],
    "color": [
     "0"
    ],
    "comment": [
     ""
    ]
   },
   "children": {}
  }
 }
};
