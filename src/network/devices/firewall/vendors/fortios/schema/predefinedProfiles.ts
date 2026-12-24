import type { PredefinedSeed } from './absentSwitch';

export const PREDEFINED_PROFILE_SEEDS: Readonly<Record<string, Readonly<Record<string, PredefinedSeed>>>> = {
 "webfilter profile": {
  "default": {
   "settings": {
    "comment": [
     "Default web filtering."
    ],
    "feature-set": [
     "flow"
    ],
    "replacemsg-group": [
     ""
    ],
    "https-replacemsg": [
     "enable"
    ],
    "web-flow-log-encoding": [
     "utf-8"
    ],
    "post-action": [
     "normal"
    ],
    "wisp": [
     "disable"
    ],
    "log-all-url": [
     "disable"
    ],
    "web-content-log": [
     "enable"
    ],
    "web-filter-command-block-log": [
     "enable"
    ],
    "web-filter-cookie-log": [
     "enable"
    ],
    "web-url-log": [
     "enable"
    ],
    "web-invalid-domain-log": [
     "enable"
    ],
    "web-ftgd-err-log": [
     "enable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "override": {
     "": {
      "ovrd-cookie": [
       "deny"
      ],
      "ovrd-scope": [
       "user"
      ],
      "profile-type": [
       "list"
      ],
      "ovrd-dur-mode": [
       "constant"
      ],
      "ovrd-dur": [
       "15m"
      ]
     }
    },
    "web": {
     "": {
      "bword-threshold": [
       "10"
      ],
      "blocklist": [
       "disable"
      ]
     }
    },
    "ftgd-wf": {
     "": {
      "rate-javascript-urls": [
       "enable"
      ],
      "rate-css-urls": [
       "enable"
      ],
      "rate-crl-urls": [
       "enable"
      ]
     }
    }
   }
  },
  "monitor-all": {
   "settings": {
    "comment": [
     "Monitor and log all visited URLs, flow-based."
    ],
    "feature-set": [
     "flow"
    ],
    "replacemsg-group": [
     ""
    ],
    "https-replacemsg": [
     "enable"
    ],
    "web-flow-log-encoding": [
     "utf-8"
    ],
    "post-action": [
     "normal"
    ],
    "wisp": [
     "disable"
    ],
    "log-all-url": [
     "enable"
    ],
    "web-content-log": [
     "disable"
    ],
    "web-filter-command-block-log": [
     "disable"
    ],
    "web-filter-cookie-log": [
     "disable"
    ],
    "web-url-log": [
     "disable"
    ],
    "web-invalid-domain-log": [
     "disable"
    ],
    "web-ftgd-err-log": [
     "disable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "override": {
     "": {
      "ovrd-cookie": [
       "deny"
      ],
      "ovrd-scope": [
       "user"
      ],
      "profile-type": [
       "list"
      ],
      "ovrd-dur-mode": [
       "constant"
      ],
      "ovrd-dur": [
       "15m"
      ]
     }
    },
    "web": {
     "": {
      "bword-threshold": [
       "10"
      ],
      "blocklist": [
       "disable"
      ]
     }
    },
    "ftgd-wf": {
     "": {
      "rate-javascript-urls": [
       "enable"
      ],
      "rate-css-urls": [
       "enable"
      ],
      "rate-crl-urls": [
       "enable"
      ]
     }
    }
   }
  },
  "sniffer-profile": {
   "settings": {
    "comment": [
     "Monitor web traffic."
    ],
    "feature-set": [
     "flow"
    ],
    "replacemsg-group": [
     ""
    ],
    "https-replacemsg": [
     "enable"
    ],
    "web-flow-log-encoding": [
     "utf-8"
    ],
    "post-action": [
     "normal"
    ],
    "wisp": [
     "disable"
    ],
    "log-all-url": [
     "disable"
    ],
    "web-content-log": [
     "enable"
    ],
    "web-filter-command-block-log": [
     "enable"
    ],
    "web-filter-cookie-log": [
     "enable"
    ],
    "web-url-log": [
     "enable"
    ],
    "web-invalid-domain-log": [
     "enable"
    ],
    "web-ftgd-err-log": [
     "enable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "override": {
     "": {
      "ovrd-cookie": [
       "deny"
      ],
      "ovrd-scope": [
       "user"
      ],
      "profile-type": [
       "list"
      ],
      "ovrd-dur-mode": [
       "constant"
      ],
      "ovrd-dur": [
       "15m"
      ]
     }
    },
    "web": {
     "": {
      "bword-threshold": [
       "10"
      ],
      "blocklist": [
       "disable"
      ]
     }
    },
    "ftgd-wf": {
     "": {
      "options": [
       "ftgd-disable"
      ],
      "rate-javascript-urls": [
       "enable"
      ],
      "rate-css-urls": [
       "enable"
      ],
      "rate-crl-urls": [
       "enable"
      ]
     }
    }
   }
  },
  "wifi-default": {
   "settings": {
    "comment": [
     "Default configuration for offloading WiFi traffic."
    ],
    "feature-set": [
     "flow"
    ],
    "replacemsg-group": [
     ""
    ],
    "options": [
     "block-invalid-url"
    ],
    "https-replacemsg": [
     "enable"
    ],
    "web-flow-log-encoding": [
     "utf-8"
    ],
    "post-action": [
     "normal"
    ],
    "wisp": [
     "disable"
    ],
    "log-all-url": [
     "disable"
    ],
    "web-content-log": [
     "enable"
    ],
    "web-filter-command-block-log": [
     "enable"
    ],
    "web-filter-cookie-log": [
     "enable"
    ],
    "web-url-log": [
     "enable"
    ],
    "web-invalid-domain-log": [
     "enable"
    ],
    "web-ftgd-err-log": [
     "enable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "override": {
     "": {
      "ovrd-cookie": [
       "deny"
      ],
      "ovrd-scope": [
       "user"
      ],
      "profile-type": [
       "list"
      ],
      "ovrd-dur-mode": [
       "constant"
      ],
      "ovrd-dur": [
       "15m"
      ]
     }
    },
    "web": {
     "": {
      "bword-threshold": [
       "10"
      ],
      "blocklist": [
       "disable"
      ]
     }
    },
    "ftgd-wf": {
     "": {
      "rate-javascript-urls": [
       "enable"
      ],
      "rate-css-urls": [
       "enable"
      ],
      "rate-crl-urls": [
       "enable"
      ]
     }
    }
   }
  }
 },
 "antivirus profile": {
  "default": {
   "settings": {
    "comment": [
     "Scan files and block viruses."
    ],
    "replacemsg-group": [
     ""
    ],
    "feature-set": [
     "flow"
    ],
    "mobile-malware-db": [
     "enable"
    ],
    "outbreak-prevention-archive-scan": [
     "enable"
    ],
    "external-blocklist-enable-all": [
     "disable"
    ],
    "ems-threat-feed": [
     "disable"
    ],
    "av-virus-log": [
     "enable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "http": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ]
     }
    },
    "ftp": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ]
     }
    },
    "imap": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ],
      "executables": [
       "virus"
      ]
     }
    },
    "pop3": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ],
      "executables": [
       "virus"
      ]
     }
    },
    "smtp": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ],
      "executables": [
       "virus"
      ]
     }
    },
    "nntp": {
     "": {
      "av-scan": [
       "disable"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ]
     }
    },
    "cifs": {
     "": {
      "av-scan": [
       "disable"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ]
     }
    },
    "nac-quar": {
     "": {
      "infected": [
       "none"
      ],
      "log": [
       "disable"
      ]
     }
    }
   }
  },
  "sniffer-profile": {
   "settings": {
    "comment": [
     "Scan files and monitor viruses."
    ],
    "replacemsg-group": [
     ""
    ],
    "feature-set": [
     "flow"
    ],
    "mobile-malware-db": [
     "enable"
    ],
    "outbreak-prevention-archive-scan": [
     "enable"
    ],
    "external-blocklist-enable-all": [
     "disable"
    ],
    "ems-threat-feed": [
     "disable"
    ],
    "av-virus-log": [
     "enable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "http": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ]
     }
    },
    "ftp": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ]
     }
    },
    "imap": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ],
      "executables": [
       "virus"
      ]
     }
    },
    "pop3": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ],
      "executables": [
       "virus"
      ]
     }
    },
    "smtp": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ],
      "executables": [
       "virus"
      ]
     }
    },
    "nntp": {
     "": {
      "av-scan": [
       "disable"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ]
     }
    },
    "cifs": {
     "": {
      "av-scan": [
       "disable"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ]
     }
    },
    "nac-quar": {
     "": {
      "infected": [
       "none"
      ],
      "log": [
       "disable"
      ]
     }
    }
   }
  },
  "wifi-default": {
   "settings": {
    "comment": [
     "Default configuration for offloading WiFi traffic."
    ],
    "replacemsg-group": [
     ""
    ],
    "feature-set": [
     "flow"
    ],
    "mobile-malware-db": [
     "enable"
    ],
    "outbreak-prevention-archive-scan": [
     "enable"
    ],
    "external-blocklist-enable-all": [
     "disable"
    ],
    "ems-threat-feed": [
     "disable"
    ],
    "av-virus-log": [
     "enable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "http": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ]
     }
    },
    "ftp": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ]
     }
    },
    "imap": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ],
      "executables": [
       "virus"
      ]
     }
    },
    "pop3": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ],
      "executables": [
       "virus"
      ]
     }
    },
    "smtp": {
     "": {
      "av-scan": [
       "block"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ],
      "executables": [
       "virus"
      ]
     }
    },
    "nntp": {
     "": {
      "av-scan": [
       "disable"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ]
     }
    },
    "cifs": {
     "": {
      "av-scan": [
       "disable"
      ],
      "outbreak-prevention": [
       "disable"
      ],
      "external-blocklist": [
       "disable"
      ],
      "quarantine": [
       "disable"
      ],
      "emulator": [
       "enable"
      ]
     }
    },
    "nac-quar": {
     "": {
      "infected": [
       "none"
      ],
      "log": [
       "disable"
      ]
     }
    }
   }
  }
 },
 "ips sensor": {
  "default": {
   "settings": {
    "comment": [
     "Prevent critical attacks."
    ],
    "replacemsg-group": [
     ""
    ],
    "block-malicious-url": [
     "disable"
    ],
    "scan-botnet-connections": [
     "disable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {}
    }
   }
  },
  "sniffer-profile": {
   "settings": {
    "comment": [
     "Monitor IPS attacks."
    ],
    "replacemsg-group": [
     ""
    ],
    "block-malicious-url": [
     "disable"
    ],
    "scan-botnet-connections": [
     "disable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {}
    }
   }
  },
  "wifi-default": {
   "settings": {
    "comment": [
     "Default configuration for offloading WiFi traffic."
    ],
    "replacemsg-group": [
     ""
    ],
    "block-malicious-url": [
     "disable"
    ],
    "scan-botnet-connections": [
     "disable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {}
    }
   }
  },
  "all_default": {
   "settings": {
    "comment": [
     "All predefined signatures with default setting."
    ],
    "replacemsg-group": [
     ""
    ],
    "block-malicious-url": [
     "disable"
    ],
    "scan-botnet-connections": [
     "disable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {}
    }
   }
  },
  "all_default_pass": {
   "settings": {
    "comment": [
     "All predefined signatures with PASS action."
    ],
    "replacemsg-group": [
     ""
    ],
    "block-malicious-url": [
     "disable"
    ],
    "scan-botnet-connections": [
     "disable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {}
    }
   }
  },
  "protect_http_server": {
   "settings": {
    "comment": [
     "Protect against HTTP server-side vulnerabilities."
    ],
    "replacemsg-group": [
     ""
    ],
    "block-malicious-url": [
     "disable"
    ],
    "scan-botnet-connections": [
     "disable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {}
    }
   }
  },
  "protect_email_server": {
   "settings": {
    "comment": [
     "Protect against email server-side vulnerabilities."
    ],
    "replacemsg-group": [
     ""
    ],
    "block-malicious-url": [
     "disable"
    ],
    "scan-botnet-connections": [
     "disable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {}
    }
   }
  },
  "protect_client": {
   "settings": {
    "comment": [
     "Protect against client-side vulnerabilities."
    ],
    "replacemsg-group": [
     ""
    ],
    "block-malicious-url": [
     "disable"
    ],
    "scan-botnet-connections": [
     "disable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {}
    }
   }
  },
  "high_security": {
   "settings": {
    "comment": [
     "Blocks all Critical/High/Medium and some Low severity vulnerabilities"
    ],
    "replacemsg-group": [
     ""
    ],
    "block-malicious-url": [
     "enable"
    ],
    "scan-botnet-connections": [
     "disable"
    ],
    "extended-log": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {},
     "2": {}
    }
   }
  }
 },
 "dnsfilter profile": {
  "default": {
   "settings": {
    "comment": [
     "Default dns filtering."
    ],
    "log-all-domain": [
     "disable"
    ],
    "sdns-ftgd-err-log": [
     "enable"
    ],
    "sdns-domain-log": [
     "enable"
    ],
    "block-action": [
     "redirect"
    ],
    "block-botnet": [
     "enable"
    ],
    "safe-search": [
     "disable"
    ],
    "strip-ech": [
     "enable"
    ],
    "redirect-portal": [
     "0.0.0.0"
    ],
    "redirect-portal6": [
     "::"
    ]
   },
   "children": {
    "domain-filter": {},
    "ftgd-dns": {}
   }
  }
 },
 "application list": {
  "default": {
   "settings": {
    "comment": [
     "Monitor all applications."
    ],
    "replacemsg-group": [
     ""
    ],
    "extended-log": [
     "disable"
    ],
    "other-application-action": [
     "pass"
    ],
    "app-replacemsg": [
     "enable"
    ],
    "other-application-log": [
     "disable"
    ],
    "enforce-default-app-port": [
     "disable"
    ],
    "force-inclusion-ssl-di-sigs": [
     "disable"
    ],
    "unknown-application-action": [
     "pass"
    ],
    "unknown-application-log": [
     "disable"
    ],
    "deep-app-inspection": [
     "enable"
    ],
    "options": [
     "allow-dns"
    ],
    "control-default-network-services": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {}
    }
   }
  },
  "sniffer-profile": {
   "settings": {
    "comment": [
     "Monitor all applications."
    ],
    "replacemsg-group": [
     ""
    ],
    "extended-log": [
     "disable"
    ],
    "other-application-action": [
     "pass"
    ],
    "app-replacemsg": [
     "enable"
    ],
    "other-application-log": [
     "disable"
    ],
    "enforce-default-app-port": [
     "disable"
    ],
    "force-inclusion-ssl-di-sigs": [
     "disable"
    ],
    "unknown-application-action": [
     "pass"
    ],
    "unknown-application-log": [
     "disable"
    ],
    "deep-app-inspection": [
     "enable"
    ],
    "control-default-network-services": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {}
    }
   }
  },
  "wifi-default": {
   "settings": {
    "comment": [
     "Default configuration for offloading WiFi traffic."
    ],
    "replacemsg-group": [
     ""
    ],
    "extended-log": [
     "disable"
    ],
    "other-application-action": [
     "pass"
    ],
    "app-replacemsg": [
     "enable"
    ],
    "other-application-log": [
     "disable"
    ],
    "enforce-default-app-port": [
     "disable"
    ],
    "force-inclusion-ssl-di-sigs": [
     "disable"
    ],
    "unknown-application-action": [
     "pass"
    ],
    "unknown-application-log": [
     "disable"
    ],
    "deep-app-inspection": [
     "disable"
    ],
    "options": [
     "allow-dns"
    ],
    "control-default-network-services": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {}
    }
   }
  },
  "block-high-risk": {
   "settings": {
    "comment": [
     ""
    ],
    "replacemsg-group": [
     ""
    ],
    "extended-log": [
     "disable"
    ],
    "other-application-action": [
     "pass"
    ],
    "app-replacemsg": [
     "enable"
    ],
    "other-application-log": [
     "disable"
    ],
    "enforce-default-app-port": [
     "disable"
    ],
    "force-inclusion-ssl-di-sigs": [
     "disable"
    ],
    "unknown-application-action": [
     "pass"
    ],
    "unknown-application-log": [
     "disable"
    ],
    "deep-app-inspection": [
     "enable"
    ],
    "options": [
     "allow-dns"
    ],
    "control-default-network-services": [
     "disable"
    ]
   },
   "children": {
    "entries": {
     "1": {},
     "2": {}
    }
   }
  }
 },
 "firewall ssl-ssh-profile": {
  "deep-inspection": {
   "settings": {
    "comment": [
     "Read-only deep inspection profile."
    ],
    "allowlist": [
     "disable"
    ],
    "block-blocklisted-certificates": [
     "enable"
    ],
    "server-cert-mode": [
     "re-sign"
    ],
    "caname": [
     "Fortinet_CA_SSL"
    ],
    "untrusted-caname": [
     "Fortinet_CA_Untrusted"
    ],
    "ssl-exemption-ip-rating": [
     "enable"
    ],
    "ssl-exemption-log": [
     "disable"
    ],
    "ssl-anomaly-log": [
     "enable"
    ],
    "ssl-negotiation-log": [
     "enable"
    ],
    "ssl-server-cert-log": [
     "disable"
    ],
    "ssl-handshake-log": [
     "disable"
    ],
    "rpc-over-https": [
     "disable"
    ],
    "mapi-over-https": [
     "disable"
    ],
    "supported-alpn": [
     "all"
    ],
    "use-ssl-server": [
     "disable"
    ]
   },
   "children": {
    "ssl": {
     "": {
      "inspect-all": [
       "disable"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ]
     }
    },
    "https": {
     "": {
      "ports": [
       "443"
      ],
      "status": [
       "deep-inspection"
      ],
      "quic": [
       "inspect"
      ],
      "udp-not-quic": [
       "allow"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ],
      "sni-server-cert-check": [
       "enable"
      ],
      "cert-probe-failure": [
       "allow"
      ],
      "min-allowed-ssl-version": [
       "tls-1.1"
      ]
     }
    },
    "ftps": {
     "": {
      "ports": [
       "990"
      ],
      "status": [
       "deep-inspection"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ],
      "min-allowed-ssl-version": [
       "tls-1.1"
      ]
     }
    },
    "imaps": {
     "": {
      "ports": [
       "993"
      ],
      "status": [
       "deep-inspection"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "client-certificate": [
       "inspect"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "pop3s": {
     "": {
      "ports": [
       "995"
      ],
      "status": [
       "deep-inspection"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "client-certificate": [
       "inspect"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "smtps": {
     "": {
      "ports": [
       "465"
      ],
      "status": [
       "deep-inspection"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "client-certificate": [
       "inspect"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "ssh": {
     "": {
      "ports": [
       "22"
      ],
      "status": [
       "disable"
      ],
      "inspect-all": [
       "disable"
      ],
      "unsupported-version": [
       "bypass"
      ],
      "ssh-tun-policy-check": [
       "disable"
      ],
      "ssh-algorithm": [
       "compatible"
      ]
     }
    },
    "dot": {
     "": {
      "status": [
       "disable"
      ],
      "quic": [
       "inspect"
      ],
      "udp-not-quic": [
       "allow"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "ssl-exempt": {
     "1": {},
     "2": {},
     "3": {},
     "4": {},
     "5": {},
     "6": {},
     "7": {},
     "8": {},
     "9": {},
     "10": {},
     "11": {},
     "12": {},
     "13": {},
     "14": {},
     "15": {},
     "16": {},
     "17": {},
     "18": {},
     "19": {},
     "20": {},
     "21": {},
     "22": {},
     "23": {},
     "24": {},
     "25": {},
     "26": {},
     "27": {},
     "28": {},
     "29": {},
     "30": {},
     "31": {},
     "32": {}
    }
   }
  },
  "custom-deep-inspection": {
   "settings": {
    "comment": [
     "Customizable deep inspection profile."
    ],
    "allowlist": [
     "disable"
    ],
    "block-blocklisted-certificates": [
     "enable"
    ],
    "server-cert-mode": [
     "re-sign"
    ],
    "caname": [
     "Fortinet_CA_SSL"
    ],
    "untrusted-caname": [
     "Fortinet_CA_Untrusted"
    ],
    "ssl-exemption-ip-rating": [
     "enable"
    ],
    "ssl-exemption-log": [
     "disable"
    ],
    "ssl-anomaly-log": [
     "enable"
    ],
    "ssl-negotiation-log": [
     "enable"
    ],
    "ssl-server-cert-log": [
     "disable"
    ],
    "ssl-handshake-log": [
     "disable"
    ],
    "rpc-over-https": [
     "disable"
    ],
    "mapi-over-https": [
     "disable"
    ],
    "supported-alpn": [
     "all"
    ],
    "use-ssl-server": [
     "disable"
    ]
   },
   "children": {
    "ssl": {
     "": {
      "inspect-all": [
       "disable"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ]
     }
    },
    "https": {
     "": {
      "ports": [
       "443"
      ],
      "status": [
       "deep-inspection"
      ],
      "quic": [
       "inspect"
      ],
      "udp-not-quic": [
       "allow"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ],
      "sni-server-cert-check": [
       "enable"
      ],
      "cert-probe-failure": [
       "allow"
      ],
      "min-allowed-ssl-version": [
       "tls-1.1"
      ]
     }
    },
    "ftps": {
     "": {
      "ports": [
       "990"
      ],
      "status": [
       "deep-inspection"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ],
      "min-allowed-ssl-version": [
       "tls-1.1"
      ]
     }
    },
    "imaps": {
     "": {
      "ports": [
       "993"
      ],
      "status": [
       "deep-inspection"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "client-certificate": [
       "inspect"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "pop3s": {
     "": {
      "ports": [
       "995"
      ],
      "status": [
       "deep-inspection"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "client-certificate": [
       "inspect"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "smtps": {
     "": {
      "ports": [
       "465"
      ],
      "status": [
       "deep-inspection"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "client-certificate": [
       "inspect"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "ssh": {
     "": {
      "ports": [
       "22"
      ],
      "status": [
       "disable"
      ],
      "inspect-all": [
       "disable"
      ],
      "unsupported-version": [
       "bypass"
      ],
      "ssh-tun-policy-check": [
       "disable"
      ],
      "ssh-algorithm": [
       "compatible"
      ]
     }
    },
    "dot": {
     "": {
      "status": [
       "disable"
      ],
      "quic": [
       "inspect"
      ],
      "udp-not-quic": [
       "allow"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "ssl-exempt": {
     "1": {},
     "2": {},
     "3": {},
     "4": {},
     "5": {},
     "6": {},
     "7": {},
     "8": {},
     "9": {},
     "10": {},
     "11": {},
     "12": {},
     "13": {},
     "14": {},
     "15": {},
     "16": {},
     "17": {},
     "18": {},
     "19": {},
     "20": {},
     "21": {},
     "22": {},
     "23": {},
     "24": {},
     "25": {},
     "26": {},
     "27": {},
     "28": {},
     "29": {},
     "30": {},
     "31": {},
     "32": {}
    }
   }
  },
  "no-inspection": {
   "settings": {
    "comment": [
     "Read-only profile that does no inspection."
    ],
    "block-blocklisted-certificates": [
     "enable"
    ],
    "caname": [
     "Fortinet_CA_SSL"
    ],
    "ssl-anomaly-log": [
     "enable"
    ],
    "ssl-negotiation-log": [
     "enable"
    ],
    "ssl-server-cert-log": [
     "disable"
    ],
    "ssl-handshake-log": [
     "disable"
    ]
   },
   "children": {
    "ssl": {
     "": {
      "inspect-all": [
       "disable"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ]
     }
    },
    "https": {
     "": {
      "status": [
       "disable"
      ],
      "quic": [
       "bypass"
      ],
      "udp-not-quic": [
       "allow"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ],
      "sni-server-cert-check": [
       "enable"
      ]
     }
    },
    "ftps": {
     "": {
      "status": [
       "disable"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "imaps": {
     "": {
      "status": [
       "disable"
      ],
      "client-certificate": [
       "inspect"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "pop3s": {
     "": {
      "status": [
       "disable"
      ],
      "client-certificate": [
       "inspect"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "smtps": {
     "": {
      "status": [
       "disable"
      ],
      "client-certificate": [
       "inspect"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "ssh": {
     "": {
      "ports": [
       "22"
      ],
      "status": [
       "disable"
      ],
      "inspect-all": [
       "disable"
      ],
      "unsupported-version": [
       "bypass"
      ],
      "ssh-tun-policy-check": [
       "disable"
      ],
      "ssh-algorithm": [
       "compatible"
      ]
     }
    },
    "dot": {
     "": {
      "status": [
       "disable"
      ],
      "quic": [
       "inspect"
      ],
      "udp-not-quic": [
       "allow"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    }
   }
  },
  "certificate-inspection": {
   "settings": {
    "comment": [
     "Read-only SSL handshake inspection profile."
    ],
    "block-blocklisted-certificates": [
     "enable"
    ],
    "caname": [
     "Fortinet_CA_SSL"
    ],
    "ssl-anomaly-log": [
     "enable"
    ],
    "ssl-negotiation-log": [
     "enable"
    ],
    "ssl-server-cert-log": [
     "disable"
    ],
    "ssl-handshake-log": [
     "disable"
    ]
   },
   "children": {
    "ssl": {
     "": {
      "inspect-all": [
       "disable"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ]
     }
    },
    "https": {
     "": {
      "ports": [
       "443"
      ],
      "status": [
       "certificate-inspection"
      ],
      "quic": [
       "inspect"
      ],
      "udp-not-quic": [
       "allow"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ],
      "sni-server-cert-check": [
       "enable"
      ],
      "cert-probe-failure": [
       "allow"
      ],
      "encrypted-client-hello": [
       "block"
      ]
     }
    },
    "ftps": {
     "": {
      "status": [
       "disable"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "imaps": {
     "": {
      "status": [
       "disable"
      ],
      "client-certificate": [
       "inspect"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "pop3s": {
     "": {
      "status": [
       "disable"
      ],
      "client-certificate": [
       "inspect"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "smtps": {
     "": {
      "status": [
       "disable"
      ],
      "client-certificate": [
       "inspect"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    },
    "ssh": {
     "": {
      "ports": [
       "22"
      ],
      "status": [
       "disable"
      ],
      "inspect-all": [
       "disable"
      ],
      "unsupported-version": [
       "bypass"
      ],
      "ssh-tun-policy-check": [
       "disable"
      ],
      "ssh-algorithm": [
       "compatible"
      ]
     }
    },
    "dot": {
     "": {
      "status": [
       "disable"
      ],
      "quic": [
       "inspect"
      ],
      "udp-not-quic": [
       "allow"
      ],
      "client-certificate": [
       "bypass"
      ],
      "unsupported-ssl-version": [
       "block"
      ],
      "unsupported-ssl-cipher": [
       "allow"
      ],
      "unsupported-ssl-negotiation": [
       "allow"
      ],
      "expired-server-cert": [
       "block"
      ],
      "revoked-server-cert": [
       "block"
      ],
      "untrusted-server-cert": [
       "allow"
      ],
      "cert-validation-timeout": [
       "allow"
      ],
      "cert-validation-failure": [
       "block"
      ]
     }
    }
   }
  }
 },
 "firewall profile-protocol-options": {
  "default": {
   "settings": {
    "comment": [
     "All default services."
    ],
    "replacemsg-group": [
     ""
    ],
    "oversize-log": [
     "disable"
    ],
    "switching-protocols-log": [
     "disable"
    ],
    "rpc-over-http": [
     "disable"
    ]
   },
   "children": {
    "http": {
     "": {
      "ports": [
       "80"
      ],
      "status": [
       "enable"
      ],
      "inspect-all": [
       "disable"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "comfort-interval": [
       "10"
      ],
      "comfort-amount": [
       "1"
      ],
      "range-block": [
       "disable"
      ],
      "strip-x-forwarded-for": [
       "disable"
      ],
      "streaming-content-bypass": [
       "enable"
      ],
      "switching-protocols": [
       "bypass"
      ],
      "unknown-http-version": [
       "reject"
      ],
      "http-0.9": [
       "allow"
      ],
      "tunnel-non-http": [
       "enable"
      ],
      "h2c": [
       "disable"
      ],
      "unknown-content-encoding": [
       "block"
      ],
      "oversize-limit": [
       "10"
      ],
      "uncompressed-oversize-limit": [
       "10"
      ],
      "uncompressed-nest-limit": [
       "12"
      ],
      "stream-based-uncompressed-limit": [
       "0"
      ],
      "scan-bzip2": [
       "enable"
      ],
      "verify-dns-for-policy-matching": [
       "enable"
      ],
      "block-page-status-code": [
       "403"
      ],
      "retry-count": [
       "0"
      ],
      "domain-fronting": [
       "block"
      ],
      "tcp-window-type": [
       "auto-tuning"
      ],
      "ssl-offloaded": [
       "no"
      ],
      "address-ip-rating": [
       "enable"
      ]
     }
    },
    "ftp": {
     "": {
      "ports": [
       "21"
      ],
      "status": [
       "enable"
      ],
      "inspect-all": [
       "disable"
      ],
      "options": [
       "splice"
      ],
      "comfort-interval": [
       "10"
      ],
      "comfort-amount": [
       "1"
      ],
      "oversize-limit": [
       "10"
      ],
      "uncompressed-oversize-limit": [
       "10"
      ],
      "uncompressed-nest-limit": [
       "12"
      ],
      "stream-based-uncompressed-limit": [
       "0"
      ],
      "scan-bzip2": [
       "enable"
      ],
      "tcp-window-type": [
       "auto-tuning"
      ],
      "ssl-offloaded": [
       "no"
      ],
      "explicit-ftp-tls": [
       "disable"
      ]
     }
    },
    "imap": {
     "": {
      "ports": [
       "143"
      ],
      "status": [
       "enable"
      ],
      "inspect-all": [
       "disable"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "options": [
       "fragmail"
      ],
      "oversize-limit": [
       "10"
      ],
      "uncompressed-oversize-limit": [
       "10"
      ],
      "uncompressed-nest-limit": [
       "12"
      ],
      "scan-bzip2": [
       "enable"
      ],
      "ssl-offloaded": [
       "no"
      ]
     }
    },
    "mapi": {
     "": {
      "ports": [
       "135"
      ],
      "status": [
       "enable"
      ],
      "options": [
       "fragmail"
      ],
      "oversize-limit": [
       "10"
      ],
      "uncompressed-oversize-limit": [
       "10"
      ],
      "uncompressed-nest-limit": [
       "12"
      ],
      "scan-bzip2": [
       "enable"
      ]
     }
    },
    "pop3": {
     "": {
      "ports": [
       "110"
      ],
      "status": [
       "enable"
      ],
      "inspect-all": [
       "disable"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "options": [
       "fragmail"
      ],
      "oversize-limit": [
       "10"
      ],
      "uncompressed-oversize-limit": [
       "10"
      ],
      "uncompressed-nest-limit": [
       "12"
      ],
      "scan-bzip2": [
       "enable"
      ],
      "ssl-offloaded": [
       "no"
      ]
     }
    },
    "smtp": {
     "": {
      "ports": [
       "25"
      ],
      "status": [
       "enable"
      ],
      "inspect-all": [
       "disable"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "options": [
       "fragmail",
       "splice"
      ],
      "oversize-limit": [
       "10"
      ],
      "uncompressed-oversize-limit": [
       "10"
      ],
      "uncompressed-nest-limit": [
       "12"
      ],
      "scan-bzip2": [
       "enable"
      ],
      "server-busy": [
       "disable"
      ],
      "ssl-offloaded": [
       "no"
      ]
     }
    },
    "nntp": {
     "": {
      "ports": [
       "119"
      ],
      "status": [
       "enable"
      ],
      "inspect-all": [
       "disable"
      ],
      "proxy-after-tcp-handshake": [
       "disable"
      ],
      "options": [
       "splice"
      ],
      "oversize-limit": [
       "10"
      ],
      "uncompressed-oversize-limit": [
       "10"
      ],
      "uncompressed-nest-limit": [
       "12"
      ],
      "scan-bzip2": [
       "enable"
      ]
     }
    },
    "ssh": {
     "": {
      "comfort-interval": [
       "10"
      ],
      "comfort-amount": [
       "1"
      ],
      "oversize-limit": [
       "10"
      ],
      "uncompressed-oversize-limit": [
       "10"
      ],
      "uncompressed-nest-limit": [
       "12"
      ],
      "stream-based-uncompressed-limit": [
       "0"
      ],
      "scan-bzip2": [
       "enable"
      ],
      "tcp-window-type": [
       "auto-tuning"
      ],
      "ssl-offloaded": [
       "no"
      ]
     }
    },
    "dns": {
     "": {
      "ports": [
       "53"
      ],
      "status": [
       "enable"
      ]
     }
    },
    "cifs": {
     "": {
      "ports": [
       "445"
      ],
      "status": [
       "enable"
      ],
      "oversize-limit": [
       "10"
      ],
      "uncompressed-oversize-limit": [
       "10"
      ],
      "uncompressed-nest-limit": [
       "12"
      ],
      "scan-bzip2": [
       "enable"
      ],
      "tcp-window-type": [
       "auto-tuning"
      ],
      "server-credential-type": [
       "none"
      ]
     }
    },
    "mail-signature": {
     "": {
      "status": [
       "disable"
      ],
      "signature": [
       ""
      ]
     }
    }
   }
  }
 },
 "system accprofile": {
  "prof_admin": {
   "settings": {
    "comments": [
     ""
    ],
    "secfabgrp": [
     "read-write"
    ],
    "ftviewgrp": [
     "read-write"
    ],
    "authgrp": [
     "read-write"
    ],
    "sysgrp": [
     "read-write"
    ],
    "netgrp": [
     "read-write"
    ],
    "loggrp": [
     "read-write"
    ],
    "fwgrp": [
     "read-write"
    ],
    "vpngrp": [
     "read-write"
    ],
    "utmgrp": [
     "read-write"
    ],
    "wanoptgrp": [
     "read-write"
    ],
    "wifi": [
     "read-write"
    ],
    "admintimeout-override": [
     "disable"
    ],
    "cli-diagnose": [
     "disable"
    ],
    "cli-get": [
     "enable"
    ],
    "cli-show": [
     "enable"
    ],
    "cli-exec": [
     "enable"
    ],
    "cli-config": [
     "enable"
    ],
    "system-execute-ssh": [
     "enable"
    ],
    "system-execute-telnet": [
     "enable"
    ]
   },
   "children": {}
  }
 },
 "user group": {
  "Guest-group": { "settings": { "member": ["guest"] }, "children": {} }
 },
 "user local": {
  "guest": {
   "settings": {
    "status": [
     "enable"
    ],
    "type": [
     "password"
    ],
    "two-factor": [
     "disable"
    ],
    "sms-server": [
     "fortiguard"
    ],
    "passwd-time": [
     "0000-00-00",
     "00:00:00"
    ],
    "authtimeout": [
     "0"
    ],
    "auth-concurrent-override": [
     "disable"
    ],
    "ppk-secret": [
     "ENC",
     "wvaIIBtvW/NrImarNKbqJ3Eves+lniBxVnyX3UnjAzaZruTxjsQ2w2iCDdkqW8xcTI9sw/EdxPHX9ZuxkPsR+i4wAtbt3WBYajD2G8Ft5hz3fsP65XeEQdN0gRpvD6IBfnBgUySChE2y29I/e+1W33e7nLo5YQoeNja8K/Kykslm23pNEdTKKIeX6SvBNGPT4CVcollmMjY3dkVA"
    ],
    "passwd": [
     "ENC",
     "V5MhIIC8uhd6D+Yk8TWMFUwG2O51t8Y+5THrOT0mdrWP3P+K70pV33t2DLW3ElceDsxyq7DV58qgy7yp4vwJnZJ1QQJT6sI7+E41L3SsUjj3YV1ylrsgLvvZGt9kfOAcn9Rg7x/ur9aV5wEMOE2kCf4q+G8fbWTaTzdg97+CcI0ucK1nz1nTWAi0mkB8WH/vkEI9d1lmMjY3dkVA"
    ]
   },
   "children": {}
  }
 },
 "webfilter ftgd-local-cat": {
  "custom1": {
   "settings": {
    "status": [
     "enable"
    ],
    "id": [
     "140"
    ]
   },
   "children": {}
  },
  "custom2": {
   "settings": {
    "status": [
     "enable"
    ],
    "id": [
     "141"
    ]
   },
   "children": {}
  }
 },
 "emailfilter profile": {
  "sniffer-profile": { "settings": { "comment": ["Malware and phishing URL monitoring."] }, "children": {} },
  "default": { "settings": { "comment": ["Malware and phishing URL filtering."] }, "children": {} }
 },
 "icap profile": {
  "default": {
   "settings": {},
   "children": {
    "icap-headers": {
     "1": { "name": ["X-Authenticated-User"], "content": ["$auth_user_uri"], "base64-encoding": ["enable"] },
     "2": { "name": ["X-Authenticated-Groups"], "content": ["$auth_group_uri"], "base64-encoding": ["enable"] }
    }
   }
  }
 },
 "file-filter profile": {
  "default": { "settings": { "comment": ["File type inspection."] }, "children": {} },
  "sniffer-profile": { "settings": { "comment": ["File type inspection."] }, "children": {} }
 },
 "casb profile": {
  "default": { "settings": {}, "children": {} }
 },
 "vpn ssl web portal": {
  "full-access": {
   "settings": {
    "tunnel-mode": ["enable"],
    "ipv6-tunnel-mode": ["enable"],
    "web-mode": ["enable"],
    "ip-pools": ["SSLVPN_TUNNEL_ADDR1"],
    "ipv6-pools": ["SSLVPN_TUNNEL_IPv6_ADDR1"]
   },
   "children": {}
  }
 },
 "system ipam": {
  "": {
   "settings": {},
   "children": {
    "pools": {
     "default-pool": { "description": [""], "subnet": ["172.31.0.0", "255.255.0.0"] },
     "lan-pool": { "description": [""], "subnet": ["192.168.0.0", "255.255.0.0"] }
    },
    "rules": {
     "role-lan": { "description": [""], "device": ["*"], "interface": ["*"], "role": ["lan"], "pool": ["lan-pool"], "dhcp": ["enable"] }
    }
   }
  }
 }
};
