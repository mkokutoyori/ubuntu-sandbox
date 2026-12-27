# Annexes {.part}

::: part-intro
Trois outils à garder près du clavier : le mémo de toutes les commandes du livre, une liste de contrôle pour l'inspection de chaque trimestre, et un glossaire pour les mots qui échappent.
:::

## Annexe A : le mémo des commandes

Toutes les commandes du livre, rangées par sujet, avec le chapitre où elles sont expliquées. Personne ne les apprend par cœur : on se souvient qu'elles existent, et l'on revient ici.

### Se débrouiller dans PowerShell

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| trouver une commande | `Get-Command *mot*` | 3 |
| savoir comment elle s'utilise | `Get-Help commande` | 3 |
| savoir où je suis, changer de dossier | `Get-Location`, `Set-Location` | 3 |
| lister un dossier, lire un fichier | `Get-ChildItem`, `Get-Content` | 3 |
| créer, copier, déplacer, supprimer | `New-Item`, `Copy-Item`, `Move-Item`, `Remove-Item` | 10, 13 |
| filtrer, trier, choisir, compter | `Where-Object`, `Sort-Object`, `Select-Object`, `Measure-Object` | 3 |
| répéter pour chaque élément | `ForEach-Object { $_ }`, `foreach ($x in $liste) { }` | 3, 22 |
| regrouper et compter | `Group-Object` | 11 |
| changer la présentation, toujours en dernier | `Format-Table`, `Format-List` | 3 |
| chercher un mot, ou une forme, dans un texte | `Select-String` | 3, 34 |
| comparer deux listes | `Compare-Object` | 17 |
| garder un tableau dans un fichier, le relire | `Export-Csv`, `Import-Csv` | 3, 20 |
| écrire du texte dans un fichier, en ajouter | `Set-Content`, `Add-Content` | 6, 14 |
| taper un secret sans l'afficher | `Read-Host -AsSecureString` | 27 |

### Connaître la machine

| Je veux savoir… | Commande | Ch. |
|-----------------|----------|-----|
| comment elle s'appelle | `hostname` | 2 |
| son adresse | `ipconfig` | 2 |
| sa version, sa révision | `ver` | 3, 18 |
| ce que Windows sait d'elle | `Get-CimInstance Win32_…` | 15 |
| quels programmes tournent | `Get-Process`, `tasklist /svc` | 15 |
| quelles fonctionnalités sont installées | `Get-WindowsFeature` | 32 |
| la renommer, la redémarrer | `Rename-Computer`, `Restart-Computer` | 27 |
| la redémarrer en prévenant, annuler | `shutdown /r /t 600 /c "raison"`, `shutdown /a` | 18 |

### Comptes et groupes de la machine

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| lister les comptes, en regarder un | `Get-LocalUser`, `net user nom` | 5 |
| lister les groupes, et qui est dedans | `Get-LocalGroup`, `Get-LocalGroupMember` | 5 |
| créer un compte, un groupe | `New-LocalUser`, `New-LocalGroup` | 5 |
| ajouter à un groupe, en retirer | `Add-LocalGroupMember`, `Remove-LocalGroupMember` | 5 |
| fermer un compte, puis le supprimer | `Disable-LocalUser`, `Remove-LocalUser` | 5 |
| changer un mot de passe | `Set-LocalUser -Password`, `net user nom *` | 6, 26 |
| débloquer un compte verrouillé | `net user nom /active:yes` | 12 |
| lire et régler les règles de mot de passe | `net accounts` | 6 |
| exporter et appliquer un modèle de sécurité | `secedit /export`, `secedit /configure` | 6, 9 |
| savoir qui je suis, et ce que je peux | `whoami /groups`, `whoami /priv` | 9 |
| ouvrir une console élevée | `Start-Process pwsh -Verb RunAs` | 9 |
| ouvrir une console sous un autre nom | `runas /user:DOMAINE\nom powershell` | 28 |

### Fichiers et partages

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| lire les droits d'un dossier | `icacls dossier`, `(Get-Acl dossier).Access` | 7 |
| couper l'héritage et poser une liste propre | `icacls dossier /inheritance:r /grant "Groupe:(OI)(CI)M"` | 7 |
| remplacer un droit au lieu d'en ajouter un | `icacls dossier /grant:r "Groupe:(OI)(CI)RX"` | 7 |
| lister les partages, et leurs droits | `Get-SmbShare`, `Get-SmbShareAccess` | 8 |
| ouvrir un partage à un groupe, le retirer à un autre | `Grant-SmbShareAccess`, `Revoke-SmbShareAccess` | 8 |
| créer un partage | `New-SmbShare` | 35 |
| chiffrer un partage | `Set-SmbShare -EncryptData $true` | 8 |
| exiger la signature | `Set-SmbServerConfiguration -RequireSecuritySignature $true` | 8 |
| voir qui est connecté, le mettre dehors | `Get-SmbSession`, `Close-SmbSession` | 8 |
| entrer dans un partage depuis Linux | `smbclient //serveur/partage -U 'compte%motdepasse' -c 'ls'` | 7 |
| me connecter à un partage, me déconnecter | `net use \\serveur\partage /user:nom`, `net use … /delete` | 2, 8 |

### Travailler à distance

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| ouvrir le Bureau à distance | `mstsc /v:serveur` | 11 |
| voir les sessions ouvertes | `qwinsta`, `quser` | 11 |
| me déconnecter, fermer ma session | `tsdiscon`, `logoff` | 11 |
| installer le serveur SSH | `Add-WindowsCapability` | 13 |
| fabriquer une clé, la confier à l'agent | `ssh-keygen -t ed25519`, `ssh-add` | 13 |
| vérifier `sshd_config` avant de redémarrer | `sshd -t` | 13 |
| ouvrir une console PowerShell ailleurs | `Enter-PSSession` | 14 |
| envoyer un ordre à plusieurs machines | `Invoke-Command -ComputerName` | 14 |
| garder une session, y copier des fichiers | `New-PSSession`, `Copy-Item -ToSession` | 14 |

### Ports et pare-feu

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| voir ce qui écoute, de l'intérieur | `Get-NetTCPConnection -State Listen`, `Get-NetUDPEndpoint`, `netstat -ano` | 15 |
| voir ce qui répond, de l'extérieur | `nmap -Pn adresse` | 1, 15 |
| essayer un seul port | `Test-NetConnection serveur -Port 445` | 16 |
| lire l'action par défaut, tout fermer | `Get-NetFirewallProfile`, `Set-NetFirewallProfile -DefaultInboundAction Block` | 16 |
| lister les règles d'entrée actives | `Get-NetFirewallRule -Direction Inbound -Enabled True` | 16 |
| connaître le port et la portée d'une règle | `Get-NetFirewallPortFilter`, `Get-NetFirewallAddressFilter` | 12, 16 |
| écrire une règle, la changer | `New-NetFirewallRule`, `Set-NetFirewallRule` | 12, 16 |
| débrancher une règle, la supprimer | `Disable-NetFirewallRule`, `Remove-NetFirewallRule` | 16 |
| chercher un relais caché | `netsh interface portproxy show all` | 17 |

### Mises à jour, antivirus, services

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| lister les correctifs installés | `Get-HotFix` | 18 |
| voir et approuver les mises à jour de WSUS | `Get-WsusUpdate`, `Approve-WsusUpdate` | 18 |
| savoir quelles machines sont en retard | `Get-WsusComputer` | 18 |
| savoir si l'antivirus est éveillé, et à jour | `Get-MpComputerStatus` | 19 |
| lire ses réglages et ses exclusions | `Get-MpPreference` | 19 |
| lire ce qu'il a trouvé | `Get-MpThreatDetection` | 19 |
| mettre à jour ses signatures, tout analyser | `Update-MpSignature`, `Start-MpScan -ScanType FullScan` | 19 |
| voir un service, l'arrêter, le démarrer | `Get-Service`, `Stop-Service`, `Start-Service` | 20 |
| l'empêcher de revenir au démarrage | `Set-Service nom -StartupType Disabled` | 20 |
| corriger son chemin, changer son compte | `sc.exe config nom binPath= …`, `… obj= …` | 20 |
| supprimer un service étranger | `Remove-Service` | 20 |

### Tâches planifiées

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| programmer une tâche | `New-ScheduledTaskAction`, `New-ScheduledTaskTrigger`, `Register-ScheduledTask` | 19 |
| lister les tâches, en supprimer une | `Get-ScheduledTask`, `Unregister-ScheduledTask` | 19, 24 |
| la lancer tout de suite, pour l'essayer | `Start-ScheduledTask` | 34 |

### Le registre

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| lire une valeur | `Get-ItemProperty clé` | 9, 22 |
| voir son **type** | `reg query clé /v nom` | 22 |
| l'écrire avec le bon type | `Set-ItemProperty clé -Name nom -Value 1 -Type DWord` | 22 |
| la retirer | `Remove-ItemProperty` | 22 |
| exporter une clé, la remettre | `reg export`, `reg import` | 22 |
| voir ce qui démarre tout seul | `Get-CimInstance Win32_StartupCommand` | 22 |

### Le routeur

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| administrer, puis configurer | `enable`, `configure terminal` | 23 |
| voir les interfaces | `show ip interface brief` | 2, 23 |
| écrire une liste d'accès | `ip access-list extended NOM`, `permit …`, `deny …` | 23 |
| l'accrocher à une interface | `ip access-group NOM in` | 23 |
| la relire, avec ses compteurs | `show access-lists` | 23 |
| lire ce qui a été refusé | `show logging` | 23 |
| **enregistrer** | `write memory` | 23 |

### Audit et journaux

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| lire un journal | `Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625}` | 6, 25 |
| savoir ce qui est audité, l'allumer | `auditpol /get`, `auditpol /set` | 24 |
| garder la recette de l'audit, la remettre | `auditpol /backup`, `auditpol /restore` | 24 |
| lire la taille d'un journal, l'agrandir | `wevtutil gl Security`, `wevtutil sl Security /ms:…` | 25 |
| vérifier la configuration de rsyslog | `rsyslogd -N1` | 25 |
| fouiller les journaux partis | `grep ' 4720 ' /var/log/distants/…` | 25, 26 |

### Le domaine

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| installer l'annuaire, créer le domaine | `Install-WindowsFeature AD-Domain-Services`, `Install-ADDSForest` | 27 |
| faire entrer une machine | `Add-Computer -DomainName` | 27 |
| vérifier le lien avec le contrôleur | `Test-ComputerSecureChannel`, `nltest /dsgetdc:domaine /force` | 27 |
| interroger le DNS | `Resolve-DnsName` | 27 |
| créer un tiroir | `New-ADOrganizationalUnit` | 27 |
| créer un compte, le fermer | `New-ADUser`, `Disable-ADAccount` | 28 |
| créer un groupe, le remplir, le relire | `New-ADGroup`, `Add-ADGroupMember`, `Get-ADGroupMember -Recursive` | 28, 31 |
| chercher les comptes par leur état | `Search-ADAccount` | 28, 31 |
| régler les mots de passe du domaine | `Set-ADDefaultDomainPasswordPolicy` | 28 |
| voir mes tickets | `klist` | 28 |
| créer une stratégie, la remplir, la lier | `New-GPO`, `Set-GPRegistryValue`, `New-GPLink` | 29 |
| l'appliquer maintenant, voir ce qui s'applique | `gpupdate /force`, `gpresult /r` | 29 |
| voir ce qui **devrait** s'appliquer à un tiroir | `Get-GPInheritance` | 29, 31 |
| lire un mot de passe LAPS, le périmer | `Get-LapsADPassword -AsPlainText`, `Set-LapsADPasswordExpirationTime` | 30 |
| savoir qui peut lire ces mots de passe | `Find-LapsADExtendedRights` | 30 |

### Chiffrement et certificats

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| voir l'état des disques | `Get-BitLockerVolume`, `manage-bde -status` | 32 |
| ajouter une clé de secours, chiffrer | `Add-BitLockerKeyProtector -RecoveryPasswordProtector`, `Enable-BitLocker` | 32 |
| fermer un disque, l'ouvrir | `Lock-BitLocker`, `Unlock-BitLocker` | 32 |
| suspendre la protection, la remettre | `Suspend-BitLocker -RebootCount 1`, `Resume-BitLocker` | 32, 34 |
| fabriquer un certificat | `New-SelfSignedCertificate` | 14, 33 |
| le distribuer | `Export-Certificate`, `Import-Certificate` | 14, 33 |
| lire un certificat dans un fichier | `Get-PfxCertificate fichier.cer` | 33 |
| voir les entrées d'un site, en ajouter une | `Get-WebBinding`, `New-WebBinding` | 33 |
| essayer un site, certificat compris | `curl.exe -v https://nom/` | 33 |
| interroger un serveur TLS | `openssl s_client -connect adresse:443` | 33 |

### Sauvegarder et restaurer

| Je veux… | Commande | Ch. |
|----------|----------|-----|
| fabriquer une copie | `wbadmin start backup` | 35 |
| lister les copies, voir ce qu'il y a dedans | `wbadmin get versions`, `wbadmin get items` | 35, 36 |
| rendre un fichier ou un dossier | `wbadmin start recovery` | 36 |
| rendre l'état du système | `wbadmin start systemstaterecovery` | 36 |
| prendre une photo du disque, les lister | `vssadmin create shadow /for=C:`, `vssadmin list shadows` | 36 |
| vérifier les empreintes du coffre | `sha256sum -c` | 35 |

### Les numéros à connaître

| Événement | Ce qu'il dit | Ch. |
|-----------|--------------|-----|
| 4624, 4625 | une connexion réussie, une connexion refusée | 4, 6 |
| 4634 | une session fermée | 11 |
| 4672 | une session ouverte avec de grands pouvoirs | 24 |
| 4688 | un programme démarré | 24 |
| 4663 | un fichier ouvert, modifié, effacé | 24 |
| 4697, 7045 | un service installé | 20, 24 |
| 4698, 4701 | une tâche planifiée créée, une tâche désactivée | 24, 25 |
| 4719 | la stratégie d'audit changée | 24 |
| 4720, 4726 | un compte créé, un compte supprimé | 24 |
| 4732 | un membre ajouté à un groupe | 24 |
| 4740 | un compte verrouillé | 6 |
| 1102 | le journal de sécurité effacé | 24 |
| 1116, 5001, 5007 | une menace trouvée, la protection coupée, un réglage changé | 19 |
| 2004 | une règle de pare-feu ajoutée | 17 |
