## Annexe B : la liste de contrôle

Une demi-heure par serveur, une fois par trimestre, et après chaque grand changement. Imprimez ces pages, cochez au crayon, datez, signez. Une case que l'on ne peut pas cocher n'est pas un échec : c'est le programme de la semaine.

### Les comptes

| ✓ | À vérifier | Comment | Ch. |
|---|------------|---------|-----|
| ☐ | Chaque compte actif a un propriétaire connu et présent | `Get-LocalUser` | 5 |
| ☐ | `Guest` est désactivé | `Get-LocalUser Guest` | 5 |
| ☐ | Les administrateurs se comptent sur une main | `Get-LocalGroupMember Administrators` | 5 |
| ☐ | Chaque administrateur a son propre compte | la même liste | 5 |
| ☐ | Douze caractères au moins, verrouillage après cinq essais | `net accounts` | 6 |
| ☐ | La complexité est exigée | `secedit /export`, ligne `PasswordComplexity` | 6 |
| ☐ | L'UAC est allumé | `EnableLUA` vaut 1 | 9 |
| ☐ | `Administrator` n'entre pas par le réseau | `SeDenyNetworkLogonRight`, avec `secedit /export` | 9 |

### Les fichiers et les partages

| ✓ | À vérifier | Comment | Ch. |
|---|------------|---------|-----|
| ☐ | Les dossiers sensibles n'héritent pas de `C:\` | `icacls dossier` : aucun `(I)` | 7 |
| ☐ | Les droits vont à des groupes, jamais à `Everyone` | `icacls`, `Get-SmbShareAccess` | 7, 8 |
| ☐ | Chaque partage a une raison d'exister | `Get-SmbShare` | 8 |
| ☐ | SMB1 est éteint, la signature est exigée | `Get-SmbServerConfiguration` | 8 |

### Les accès à distance

| ✓ | À vérifier | Comment | Ch. |
|---|------------|---------|-----|
| ☐ | Seuls les bons comptes ont le Bureau à distance | `Get-LocalGroupMember "Remote Desktop Users"` | 11 |
| ☐ | NLA est exigée | `UserAuthentication` vaut 1 | 12 |
| ☐ | Les sessions oubliées se ferment | `MaxIdleTime`, `MaxDisconnectionTime` | 12 |
| ☐ | SSH n'accepte que des clés | `PasswordAuthentication no` dans `sshd_config` | 13 |
| ☐ | Chaque clé autorisée est reconnue | relire `administrators_authorized_keys` | 13 |
| ☐ | WinRM n'écoute qu'en HTTPS | `winrm enumerate winrm/config/listener` | 14 |

### Le réseau

| ✓ | À vérifier | Comment | Ch. |
|---|------------|---------|-----|
| ☐ | Chaque port ouvert a une raison | `Get-NetTCPConnection -State Listen` | 15 |
| ☐ | NetBIOS, LLMNR et mDNS se taisent | plus de port 139, 5353 ni 5355 | 15 |
| ☐ | Tout ce qui n'est pas prévu est refusé | `Get-NetFirewallProfile` : `Block`, trois fois | 16 |
| ☐ | Les règles sont celles de la photographie | `Compare-Object` avec `regles.txt` | 17 |
| ☐ | Aucun relais caché | `netsh interface portproxy show all` | 17 |
| ☐ | Vu d'Internet, rien ne répond | `nmap -Pn` depuis l'extérieur | 16, 23 |
| ☐ | Le routeur filtre dans les trois sens | `show access-lists` | 23 |
| ☐ | Sa configuration est enregistrée | `show startup-config` | 23 |

### Le système

| ✓ | À vérifier | Comment | Ch. |
|---|------------|---------|-----|
| ☐ | Le dernier correctif a moins d'un mois | `Get-HotFix` | 18 |
| ☐ | Aucune machine ne manque à l'appel | `Get-WsusComputer` | 18 |
| ☐ | L'antivirus est éveillé, ses signatures ont moins de deux jours | `Get-MpComputerStatus` | 19 |
| ☐ | Chaque exclusion est justifiée | `(Get-MpPreference).ExclusionPath` | 19 |
| ☐ | Le spouleur est coupé si personne n'imprime | `Get-Service Spooler` | 20 |
| ☐ | Aucun service inconnu | `Compare-Object` avec `services.csv` | 20 |
| ☐ | Rien d'inconnu ne démarre tout seul | `Win32_StartupCommand`, `Get-ScheduledTask` | 22, 25 |
| ☐ | NTLM version 1 est refusé | `LmCompatibilityLevel` vaut 5 | 22 |
| ☐ | TLS 1.0 et 1.1 sont éteints | `reg query …\SCHANNEL\Protocols /s` | 22 |
| ☐ | La mémoire de `lsass` est protégée | `RunAsPPL` vaut 1, événement 12 | 22 |

### Les journaux

| ✓ | À vérifier | Comment | Ch. |
|---|------------|---------|-----|
| ☐ | L'audit est celui de la recette | `auditpol /backup`, puis `Compare-Object` | 24, 25 |
| ☐ | Le journal est assez grand | `wevtutil gl Security` | 25 |
| ☐ | La copie part, et arrive | la date de `192.168.20.10.log` | 25 |
| ☐ | Aucun trou dans la numérotation | la ligne `awk` du chapitre 25 | 25 |
| ☐ | Quelqu'un lit le contrôle du matin | demandez-lui ce qu'il disait hier | 21, 25 |

### Le domaine

| ✓ | À vérifier | Comment | Ch. |
|---|------------|---------|-----|
| ☐ | Le contrôleur ne rend aucun autre service | `Get-WindowsFeature` | 27, 32 |
| ☐ | Les quatre groupes tout-puissants sont courts | `Get-ADGroupMember -Recursive` | 31 |
| ☐ | Aucun compte abandonné | `Search-ADAccount -AccountInactive -UsersOnly` | 28 |
| ☐ | Aucun mot de passe éternel | `Search-ADAccount -PasswordNeverExpires` | 31 |
| ☐ | Mots de passe et verrouillage réglés pour tous | `Get-ADDefaultDomainPasswordPolicy` | 28 |
| ☐ | Aucune stratégie débranchée | `Get-GPInheritance` | 31 |
| ☐ | LAPS a visité chaque poste | `Get-LapsADPassword`, colonne `PasswordUpdateTime` | 30 |
| ☐ | Seul le support lit ces mots de passe | `Find-LapsADExtendedRights` | 30 |

### Le chiffrement et les copies

| ✓ | À vérifier | Comment | Ch. |
|---|------------|---------|-----|
| ☐ | Chaque disque est `FullyEncrypted` **et** `On` | `Get-BitLockerVolume` | 32 |
| ☐ | Chaque clé de secours est au coffre, et a été essayée | `manage-bde -unlock` | 32 |
| ☐ | Aucun site ne répond en clair | `Get-WebBinding -Protocol http` | 33 |
| ☐ | Aucun certificat ne meurt dans le mois | `NotAfter`, dans `Cert:\LocalMachine\My` | 33 |
| ☐ | La copie de cette nuit existe, ici et au coffre | `wbadmin get versions`, `ls /srv/copies` | 35 |
| ☐ | Le serveur ne peut rien écrire dans le coffre | essayer | 35 |
| ☐ | Une restauration a été **jouée** ce trimestre | la date, sur la feuille | 36 |

::: remember
Une case cochée sans regarder est pire qu'une case vide : elle rassure. Tapez la commande, lisez la réponse, puis cochez.
:::
