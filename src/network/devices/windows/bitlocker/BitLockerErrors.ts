export interface BitLockerError {
  readonly code: string;
  readonly text: string;
}

export const BITLOCKER_ERRORS = {
  ACCESS_DENIED: { code: '0x80070005', text: 'Access is denied.' },
  LOCKED_VOLUME: { code: '0x80310000', text: 'This drive is locked by BitLocker Drive Encryption. You must unlock this drive from Control Panel.' },
  NOT_ENCRYPTED: { code: '0x80310001', text: 'The drive is not encrypted.' },
  NOT_DATA_VOLUME: { code: '0x80310019', text: 'The operation attempted cannot be performed on an operating system drive.' },
  KEY_REQUIRED: { code: '0x8031001D', text: 'One or more BitLocker key protectors are required. You cannot delete the last key on this drive.' },
  VOLUME_BOUND_ALREADY: { code: '0x8031001F', text: 'The drive specified is already configured to be automatically unlocked on the current computer.' },
  OS_NOT_PROTECTED: { code: '0x80310020', text: 'The operating system drive is not protected by BitLocker Drive Encryption.' },
  VOLUME_NOT_BOUND: { code: '0x80310017', text: 'The data drive specified is not set to automatically unlock on the current computer and cannot be unlocked automatically.' },
  TPM_ON_DATA_VOLUME: { code: '0x80310023', text: 'BitLocker cannot use the Trusted Platform Module (TPM) to protect a data drive. TPM protection can only be used with the operating system drive.' },
  FAILED_AUTHENTICATION: { code: '0x80310027', text: 'The drive cannot be unlocked with the key provided. Confirm that you have provided the correct key and try again.' },
  AUTOUNLOCK_ENABLED: { code: '0x80310029', text: 'BitLocker Drive Encryption cannot be turned off on the operating system drive until the auto unlock feature has been disabled for the fixed data drives and removable data drives associated with this computer.' },
  PROTECTOR_EXISTS: { code: '0x80310031', text: 'This key protector cannot be added. Only one key protector of this type is allowed for this drive.' },
  PROTECTOR_NOT_FOUND: { code: '0x80310033', text: 'The specified key protector was not found on the drive. Try another key protector.' },
  INVALID_PASSWORD_FORMAT: { code: '0x80310035', text: 'The format of the recovery password provided is invalid. BitLocker recovery passwords are 48 digits. Verify that the recovery password is in the correct format and then try again.' },
  PIN_LENGTH: { code: '0x80310068', text: 'The PIN provided does not meet minimum or maximum length requirements.' },
  OS_VOLUME_PASSPHRASE: { code: '0x8031006D', text: 'A password cannot be added to the operating system drive.' },
  PASSPHRASE_TOO_SHORT: { code: '0x80310080', text: 'Your password does not meet minimum password length requirements. By default, passwords must be at least 8 characters in length. Check with your system administrator for the password length requirement in your organization.' },
} as const satisfies Record<string, BitLockerError>;
