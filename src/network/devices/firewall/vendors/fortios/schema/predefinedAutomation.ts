import type { PredefinedSeed } from './absentSwitch';

export const PREDEFINED_AUTOMATION_SEEDS: Readonly<Record<string, Readonly<Record<string, PredefinedSeed>>>> = {
 "system automation-trigger": {
  "Network Down": {
   "settings": {
    "description": [
     "A network connection is down."
    ],
    "event-type": [
     "event-log"
    ],
    "logid": [
     "20099"
    ]
   },
   "children": {
    "fields": {
     "1": {
      "name": [
       "status"
      ],
      "value": [
       "DOWN"
      ]
     }
    }
   }
  },
  "HA Failover": {
   "settings": {
    "description": [
     "A HA failover has occurred."
    ],
    "event-type": [
     "ha-failover"
    ]
   },
   "children": {}
  },
  "Reboot": {
   "settings": {
    "description": [
     "A FortiGate is rebooted."
    ],
    "event-type": [
     "reboot"
    ]
   },
   "children": {}
  },
  "FortiAnalyzer Connection Down": {
   "settings": {
    "description": [
     "A FortiAnalyzer connection is down."
    ],
    "event-type": [
     "event-log"
    ],
    "logid": [
     "22902"
    ]
   },
   "children": {}
  },
  "License Expiry": {
   "settings": {
    "description": [
     "A FortiGate license is near expiration."
    ],
    "event-type": [
     "license-near-expiry"
    ]
   },
   "children": {}
  },
  "Compromised Host": {
   "settings": {
    "description": [
     "An incident of compromise has been detected on a host endpoint."
    ]
   },
   "children": {}
  },
  "Incoming Webhook Call": {
   "settings": {
    "description": [
     "An incoming webhook call is received"
    ],
    "event-type": [
     "incoming-webhook"
    ]
   },
   "children": {}
  },
  "Any Security Rating Notification": {
   "settings": {
    "description": [
     "A security rating summary report has been generated."
    ],
    "event-type": [
     "security-rating-summary"
    ]
   },
   "children": {}
  },
  "Auto Firmware upgrade": {
   "settings": {
    "description": [
     "Automatic firmware upgrade."
    ],
    "event-type": [
     "event-log"
    ],
    "logid": [
     "22094",
     "22095",
     "32263"
    ]
   },
   "children": {}
  },
  "Anomaly Logs": {
   "settings": {
    "event-type": [
     "anomaly-logs"
    ]
   },
   "children": {}
  },
  "IPS Logs": {
   "settings": {
    "event-type": [
     "ips-logs"
    ]
   },
   "children": {}
  },
  "SSH Logs": {
   "settings": {
    "event-type": [
     "ssh-logs"
    ]
   },
   "children": {}
  },
  "Traffic Violation": {
   "settings": {
    "event-type": [
     "traffic-violation"
    ]
   },
   "children": {}
  },
  "Virus Logs": {
   "settings": {
    "event-type": [
     "virus-logs"
    ]
   },
   "children": {}
  },
  "Webfilter Violation": {
   "settings": {
    "event-type": [
     "webfilter-violation"
    ]
   },
   "children": {}
  }
 },
 "system automation-action": {
  "Access Layer Quarantine": {
   "settings": {
    "description": [
     "Quarantine the MAC address on access layer devices (FortiSwitch and FortiAP)."
    ],
    "action-type": [
     "quarantine"
    ]
   },
   "children": {}
  },
  "FortiClient Quarantine": {
   "settings": {
    "description": [
     "Use FortiClient EMS to quarantine the endpoint device."
    ],
    "action-type": [
     "quarantine-forticlient"
    ]
   },
   "children": {}
  },
  "FortiNAC Quarantine": {
   "settings": {
    "action-type": [
     "quarantine-fortinac"
    ]
   },
   "children": {}
  },
  "IP Ban": {
   "settings": {
    "action-type": [
     "ban-ip"
    ]
   },
   "children": {}
  },
  "FortiExplorer Notification": {
   "settings": {
    "action-type": [
     "fortiexplorer-notification"
    ]
   },
   "children": {}
  },
  "Email Notification": {
   "settings": {
    "description": [
     "Send a custom email to the specified recipient(s)."
    ],
    "action-type": [
     "email"
    ],
    "email-subject": [
     "%%log.logdesc%%"
    ]
   },
   "children": {}
  },
  "CLI Script - System Status": {
   "settings": {
    "action-type": [
     "cli-script"
    ]
   },
   "children": {}
  },
  "Reboot FortiGate": {
   "settings": {
    "description": [
     "Reboot this FortiGate unit."
    ],
    "action-type": [
     "system-actions"
    ],
    "system-action": [
     "reboot"
    ],
    "minimum-interval": [
     "300"
    ]
   },
   "children": {}
  },
  "Shutdown FortiGate": {
   "settings": {
    "action-type": [
     "system-actions"
    ],
    "system-action": [
     "shutdown"
    ]
   },
   "children": {}
  },
  "Backup Config Disk": {
   "settings": {
    "description": [
     "Backup the configuration on disk."
    ],
    "action-type": [
     "system-actions"
    ],
    "system-action": [
     "backup-config"
    ]
   },
   "children": {}
  }
 },
 "system automation-stitch": {
  "Network Down": {
   "settings": {
    "description": [
     "Send an email when a network goes down."
    ],
    "status": [
     "disable"
    ],
    "trigger": [
     "Network Down"
    ]
   },
   "children": {
    "actions": {
     "1": {
      "action": [
       "Email Notification"
      ]
     }
    }
   }
  },
  "HA Failover": {
   "settings": {
    "description": [
     "Send an email when a HA failover is detected."
    ],
    "status": [
     "disable"
    ],
    "trigger": [
     "HA Failover"
    ]
   },
   "children": {
    "actions": {
     "1": {
      "action": [
       "Email Notification"
      ]
     }
    }
   }
  },
  "Reboot": {
   "settings": {
    "description": [
     "Send an email when a FortiGate is rebooted."
    ],
    "status": [
     "disable"
    ],
    "trigger": [
     "Reboot"
    ]
   },
   "children": {
    "actions": {
     "1": {
      "action": [
       "Email Notification"
      ]
     }
    }
   }
  },
  "FortiAnalyzer Connection Down": {
   "settings": {
    "description": [
     "Send a email notification when the connection to FortiAnalyzer is lost."
    ],
    "status": [
     "disable"
    ],
    "trigger": [
     "FortiAnalyzer Connection Down"
    ]
   },
   "children": {
    "actions": {
     "1": {
      "action": [
       "Email Notification"
      ]
     }
    }
   }
  },
  "License Expired Notification": {
   "settings": {
    "description": [
     "Send a email notification when a license is near expiration."
    ],
    "status": [
     "disable"
    ],
    "trigger": [
     "License Expiry"
    ]
   },
   "children": {
    "actions": {
     "1": {
      "action": [
       "Email Notification"
      ]
     }
    }
   }
  },
  "Compromised Host Quarantine": {
   "settings": {
    "description": [
     "Quarantine a compromised host on FortiAPs, FortiSwitches, and FortiClient EMS."
    ],
    "status": [
     "disable"
    ],
    "trigger": [
     "Compromised Host"
    ]
   },
   "children": {
    "actions": {
     "1": {
      "action": [
       "Access Layer Quarantine"
      ]
     },
     "2": {
      "action": [
       "FortiClient Quarantine"
      ]
     }
    }
   }
  },
  "Incoming Webhook Quarantine": {
   "settings": {
    "description": [
     "Quarantine a provided MAC address on FortiAPs, FortiSwitches, and FortiClient EMS using an Incoming Webhook."
    ],
    "status": [
     "disable"
    ],
    "trigger": [
     "Incoming Webhook Call"
    ]
   },
   "children": {
    "actions": {
     "1": {
      "action": [
       "Access Layer Quarantine"
      ]
     },
     "2": {
      "action": [
       "FortiClient Quarantine"
      ]
     }
    }
   }
  },
  "Security Rating Notification": {
   "settings": {
    "description": [
     "Send a email notification when a new Security Rating report is available."
    ],
    "status": [
     "disable"
    ],
    "trigger": [
     "Any Security Rating Notification"
    ]
   },
   "children": {
    "actions": {
     "1": {
      "action": [
       "Email Notification"
      ]
     }
    }
   }
  },
  "Firmware upgrade notification": {
   "settings": {
    "description": [
     "Automatic firmware upgrade notification."
    ],
    "trigger": [
     "Auto Firmware upgrade"
    ]
   },
   "children": {
    "actions": {
     "1": {
      "action": [
       "Email Notification"
      ]
     }
    }
   }
  }
 }
};
