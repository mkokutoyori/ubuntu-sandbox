## TP : le déménagement

Les disques sont chiffrés, l'agenda est en HTTPS. Le cabinet, lui, change d'adresse : trois rues plus loin, des bureaux plus grands. Un serveur qui déménage, c'est un serveur que quelqu'un débranche, porte, repose, et « remet en route ». Vous connaissez la règle : l'énoncé, les indices, la correction, dans cet ordre.

### Le cahier des charges

Le déménageur informatique a travaillé tout le week-end. Il est efficace, il est aimable, il a laissé un mot : « *Tout marche, j'ai simplifié deux ou trois choses.* »

C'est vous qui jouez son rôle. Sur `SRV-ARPEGE` :

```powershell
PS C:\Users\Administrator> $cle = (Get-BitLockerVolume D:).KeyProtector | Where-Object KeyProtectorType -eq 'RecoveryPassword'
PS C:\Users\Administrator> Set-Content C:\Compta\cles-disque.txt "Disque D: $($cle.RecoveryPassword)"
PS C:\Users\Administrator> Suspend-BitLocker C: -RebootCount 0 | Out-Null
PS C:\Users\Administrator> Disable-BitLockerAutoUnlock D: | Out-Null
PS C:\Users\Administrator> New-WebBinding -Name Agenda -Protocol http -Port 80
PS C:\Users\Administrator> Set-NetFirewallRule -Name Arpege-Web -LocalPort 80,443
PS C:\Users\Administrator> $neuf = New-SelfSignedCertificate -DnsName agenda -CertStoreLocation Cert:\LocalMachine\My
PS C:\Users\Administrator> $liaison = Get-WebBinding -Name Agenda -Protocol https
PS C:\Users\Administrator> $liaison.RemoveSslCertificate()
PS C:\Users\Administrator> $liaison.AddSslCertificate($neuf.Thumbprint, "My")
PS C:\Users\Administrator> Restart-Computer
```

Oubliez tout. C'est le premier matin dans les nouveaux bureaux, et Marie est déjà au téléphone. Votre mission :

1. **L'appel de Marie.** L'agenda affiche une page rouge. Le déménageur, au téléphone, lui conseille d'enlever le `s` de `https` : « chez moi, ça marche très bien ». Qu'en pensez-vous ?
2. **Les archives.** Le patron ne trouve plus les dossiers clos. Où sont-ils ? Et dans quel état sont les disques ?
3. **Réparez les disques**, et prouvez que les archives sont là.
4. **La fuite.** Le déménageur a eu besoin de la clé de secours. Qu'en a-t-il fait ? Est-elle encore secrète ?
5. **Le site.** Rendez à l'agenda sa vraie carte d'identité, et rien qu'une porte.
6. **Le poste oublié.** Nous avons chiffré le serveur. Et l'ordinateur de la comptabilité, posé sur un bureau, près de la fenêtre ?
7. **Le contrôle du matin.** Écrivez un script qui aurait vu tout cela, et prouvez-le.
8. **La contre-visite.** Que voit Marie ? Que voit le pirate ?

### Indices

- `curl.exe` sans option vérifie le certificat ; c'est lui qui a raison, pas le déménageur ;
- `Get-BitLockerVolume` a deux colonnes à lire ensemble, `VolumeStatus` et `ProtectionStatus` ;
- une clé de secours a une forme très reconnaissable : huit groupes de six chiffres. `Select-String` sait chercher une **forme** ;
- on n'efface pas un secret qui a fui : on le **remplace** ;
- `(Get-WebBinding …).certificateHash` donne l'empreinte servie par le site ; `Cert:\LocalMachine\My` dit à qui elle appartient ;
- le TPM existe aussi sur les postes ;
- `Where-Object NotAfter -lt (Get-Date).AddDays(30)` trouve les certificats proches de la fin.

### Correction

#### 1. L'appel de Marie

Nous sommes sur `PC-COMPTA` :

```powershell
PS C:\Users\User> curl.exe https://srv-arpege.arpege.lan/
curl: (60) SSL certificate problem: self-signed certificate
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
PS C:\Users\User> curl.exe -s -o NUL -w "%{http_code}" http://srv-arpege.arpege.lan/
000
```

`self-signed certificate` : le serveur présente un certificat que ce poste ne connaît pas. Au chapitre 33, nous lui avons pourtant donné le bon. Ce n'est donc **plus le même**, et le poste fait exactement son travail en refusant.

La seconde commande suit le conseil du déménageur. Cherchez le code de réponse : `000`, il n'y en a pas. C'est le routeur qui nous a sauvés : depuis le chapitre 33, la comptabilité n'a le droit de parler à l'agenda que par le port 443. Depuis `PC-ADMIN`, que le routeur laisse passer, « ça marche », en effet, et le mot de passe part en clair.

#### 2. Les archives

```powershell
PS C:\Users\Administrator> Get-ChildItem D:\Archives
Get-ChildItem: Cannot find drive. A drive with the name 'D' does not exist.
PS C:\Users\Administrator> Get-BitLockerVolume
VolumeType      Mount CapacityGB VolumeStatus           Encryption KeyProtector              AutoUnlock Protection
                Point                                   Percentage                           Enabled    Status
----------      ----- ---------- ------------           ---------- ------------              ---------- ----------
OperatingSystem C:        100.00 FullyEncrypted         100        {RecoveryPassword, Tpm}              Off
Data            D:          0.00                                   {Password, RecoveryPas... False      Unknown
PS C:\Users\Administrator> manage-bde -status C:
BitLocker Drive Encryption: Configuration Tool version 10.0.20348
Copyright (C) 2013 Microsoft Corporation. All rights reserved.

Volume C: [Windows]
[OS Volume]

    Size:                 100.00 GB
    BitLocker Version:    2.0
    Conversion Status:    Fully Encrypted
    Percentage Encrypted: 100.0%
    Encryption Method:    XTS-AES 128
    Protection Status:    Protection Off
    Lock Status:          Unlocked
    Identification Field: Unknown
    Key Protectors:
        Numerical Password
        TPM
```

Deux pannes différentes, avec deux gravités différentes :

- `D:` affiche `0.00` et `Unknown`, comme au chapitre 32 : il est **verrouillé**. Il ne s'est pas ouvert au démarrage. C'est gênant, et c'est **sûr** : personne ne peut le lire, nous compris ;
- `C:` est `FullyEncrypted`, avec `ProtectionStatus` à `Off`. Il fonctionne, personne ne s'est plaint, et c'est **grave** : la clé est posée à côté de la serrure, sans limite de durée. Le serveur a attendu sur un trottoir, dans cet état, pendant que le camion se garait.

Retenez-le : la panne qui fait du bruit n'est pas toujours la plus dangereuse.

#### 3. Réparer les disques

La protection de `C:` d'abord. Puis `D:`, avec son mot de passe, et la clé qui va de nouveau se ranger sur `C:` :

```powershell
PS C:\Users\Administrator> Resume-BitLocker C: | Out-Null
PS C:\Users\Administrator> Unlock-BitLocker D: -Password (Read-Host "Mot de passe du disque D" -AsSecureString) | Out-Null
Mot de passe du disque D:
PS C:\Users\Administrator> Enable-BitLockerAutoUnlock D: | Out-Null
PS C:\Users\Administrator> Get-ChildItem D:\Archives
    Directory: D:\Archives

Mode                 LastWriteTime         Length Name
----                 -------------         ------ ----
-a---          12/21/2026  8:10 AM             94 clients-2015.csv
PS C:\Users\Administrator> Get-BitLockerVolume
VolumeType      Mount CapacityGB VolumeStatus           Encryption KeyProtector              AutoUnlock Protection
                Point                                   Percentage                           Enabled    Status
----------      ----- ---------- ------------           ---------- ------------              ---------- ----------
OperatingSystem C:        100.00 FullyEncrypted         100        {RecoveryPassword, Tpm}              On
Data            D:         50.00 FullyEncrypted         100        {Password, RecoveryPas... True       On
```

::: question
**Pourquoi dans cet ordre ?**

Parce que l'ouverture automatique range la clé de `D:` sur `C:`. Autant refermer le tiroir avant d'y remettre quelque chose.
:::

#### 4. La fuite

Une clé de secours, c'est huit groupes de six chiffres séparés par des tirets. Cela s'écrit `(\d{6}-){7}\d{6}` : sept fois « six chiffres et un tiret », puis six chiffres. Cherchons cette forme dans les fichiers du serveur :

```powershell
PS C:\Users\Administrator> Get-ChildItem C:\Compta,C:\Agenda,C:\Users,C:\Administration -Recurse -File | Select-String '(\d{6}-){7}\d{6}' | Format-Table Filename,LineNumber
Filename        LineNumber
--------        ----------
cles-disque.txt          1
PS C:\Users\Administrator> icacls C:\Compta\cles-disque.txt
C:\Compta\cles-disque.txt BUILTIN\Administrators:(I)(F)
                          NT AUTHORITY\SYSTEM:(I)(F)
                          SRV-ARPEGE\Comptables:(I)(M)
                          ARPEGE\GG-Comptabilite:(I)(M)

Successfully processed 1 files; Failed processing 0 files
```

Elle est là. Dans `C:\Compta`, un dossier **partagé**, que toute la comptabilité peut ouvrir, et que la sauvegarde recopie chaque nuit sur une autre machine. Le déménageur l'a posée là « pour la retrouver ».

Supprimer le fichier ne suffit pas. Qui l'a lu ? Qui l'a copié ? La sauvegarde, au moins. Nous ne pouvons pas le savoir, donc nous n'essayons pas : cette clé est **brûlée**, on la remplace.

```powershell
PS C:\Users\Administrator> $ancienne = (Get-BitLockerVolume D:).KeyProtector | Where-Object KeyProtectorType -eq 'RecoveryPassword'
PS C:\Users\Administrator> Add-BitLockerKeyProtector D: -RecoveryPasswordProtector | Out-Null
WARNING: ACTIONS REQUIRED:

    1. Save this numerical recovery password in a secure location away from
    your computer:

    297924-270886-293920-347754-282656-100628-584397-308726

    To prevent data loss, save this password immediately. This password helps
    ensure that you can unlock the encrypted volume.
PS C:\Users\Administrator> Remove-BitLockerKeyProtector D: -KeyProtectorId $ancienne.KeyProtectorId | Out-Null
PS C:\Users\Administrator> Remove-Item C:\Compta\cles-disque.txt
PS C:\Users\Administrator> $nouvelle = (Get-BitLockerVolume D:).KeyProtector | Where-Object KeyProtectorType -eq 'RecoveryPassword'
PS C:\Users\Administrator> $nouvelle | Format-List KeyProtectorId,RecoveryPassword
KeyProtectorId   : {BAC2A0B9-102E-4C1D-AE59-B4D9C06F37CA}
RecoveryPassword : 297924-270886-293920-347754-282656-100628-584397-308726
```

On ajoute la nouvelle **avant** de retirer l'ancienne : le disque n'est jamais sans secours. Le disque n'a pas besoin d'être chiffré à nouveau, d'ailleurs. On a changé la clé du coffre-fort où dort la vraie clé, pas la vraie clé.

La preuve, avec l'ancienne puis avec la nouvelle :

```powershell
PS C:\Users\Administrator> Lock-BitLocker D: -ForceDismount | Out-Null
PS C:\Users\Administrator> Unlock-BitLocker D: -RecoveryPassword $ancienne.RecoveryPassword
Unlock-BitLocker: The drive cannot be unlocked with the key provided. Confirm that you have provided the correct key and try again. (Exception from HRESULT: 0x80310027)
PS C:\Users\Administrator> Unlock-BitLocker D: -RecoveryPassword $nouvelle.RecoveryPassword
VolumeType      Mount CapacityGB VolumeStatus           Encryption KeyProtector              AutoUnlock Protection
                Point                                   Percentage                           Enabled    Status
----------      ----- ---------- ------------           ---------- ------------              ---------- ----------
Data            D:         50.00 FullyEncrypted         100        {Password, ExternalKey... True       On
```

L'ancienne feuille est bonne pour la corbeille, et la nouvelle part dans le coffre du patron. **Avant** la pause café.

#### 5. Le site

```powershell
PS C:\Users\Administrator> Get-WebBinding -Name Agenda
protocol bindingInformation
-------- ------------------
https    *:443:
http     *:80:
PS C:\Users\Administrator> (Get-NetFirewallRule -Name Arpege-Web | Get-NetFirewallPortFilter).LocalPort
80
443
PS C:\Users\Administrator> (Get-WebBinding -Name Agenda -Protocol https).certificateHash
6A16E30108C8AD489D8C57214DEF3604CD5E7071
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\My | Format-Table Subject,NotAfter,Thumbprint
Subject                  NotAfter              Thumbprint
-------                  --------              ----------
CN=SRV-ARPEGE            12/21/2027 9:59:44 AM C759F847B67582053A54549420EEC74157951BEE
CN=srv-arpege.arpege.lan 1/13/2028 8:40:14 AM  F6ED532A087260A5FDB323A25F990EC2F53FBE4A
CN=agenda                1/13/2028 8:40:15 AM  6A16E30108C8AD489D8C57214DEF3604CD5E7071
```

Tout y est. Une liaison `http` revenue sur le port 80, et le pare-feu rouvert pour elle. Une liaison `https` qui sert l'empreinte du certificat `CN=agenda`, fabriqué pendant le week-end. Et notre bon certificat, `CN=srv-arpege.arpege.lan`, toujours dans le magasin, que plus personne n'utilise.

La tentation serait de distribuer le nouveau aux postes. Mais `agenda` n'est pas le nom que les gens tapent : même approuvé, il serait refusé. On remet l'ancien, et on fait le ménage, sans oublier le pare-feu :

```powershell
PS C:\Users\Administrator> $bon = Get-ChildItem Cert:\LocalMachine\My | Where-Object Subject -eq 'CN=srv-arpege.arpege.lan'
PS C:\Users\Administrator> $liaison = Get-WebBinding -Name Agenda -Protocol https
PS C:\Users\Administrator> $liaison.RemoveSslCertificate()
PS C:\Users\Administrator> $liaison.AddSslCertificate($bon.Thumbprint, "My")
PS C:\Users\Administrator> Get-WebBinding -Name Agenda -Protocol http | Remove-WebBinding
PS C:\Users\Administrator> Set-NetFirewallRule -Name Arpege-Web -LocalPort 443
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\My | Where-Object Subject -eq 'CN=agenda' | Remove-Item
PS C:\Users\Administrator> Get-Website
Name   ID State   Physical Path                 Bindings
----   -- -----   -------------                 --------
Agenda 1  Started C:\Agenda                     https *:443:
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\My | Format-Table Subject,NotAfter,Thumbprint
Subject                  NotAfter              Thumbprint
-------                  --------              ----------
CN=SRV-ARPEGE            12/21/2027 9:59:44 AM C759F847B67582053A54549420EEC74157951BEE
CN=srv-arpege.arpege.lan 1/13/2028 8:40:14 AM  F6ED532A087260A5FDB323A25F990EC2F53FBE4A
```

Une liaison, un certificat pour le site, un autre pour l'administration à distance du chapitre 14. Un magasin de certificats bien tenu se lit d'un coup d'œil.

#### 6. Le poste oublié

```powershell
PS C:\Users\Administrator> Get-BitLockerVolume
VolumeType      Mount CapacityGB VolumeStatus           Encryption KeyProtector              AutoUnlock Protection
                Point                                   Percentage                           Enabled    Status
----------      ----- ---------- ------------           ---------- ------------              ---------- ----------
OperatingSystem C:        100.00 FullyDecrypted         0          {}                                   Off
Data            D:         50.00 FullyDecrypted         0          {}                                   Off
PS C:\Users\Administrator> Add-BitLockerKeyProtector C: -RecoveryPasswordProtector
WARNING: ACTIONS REQUIRED:

    1. Save this numerical recovery password in a secure location away from
    your computer:

    194843-690316-103532-189739-719092-606166-142868-187891

    To prevent data loss, save this password immediately. This password helps
    ensure that you can unlock the encrypted volume.

VolumeType      Mount CapacityGB VolumeStatus           Encryption KeyProtector              AutoUnlock Protection
                Point                                   Percentage                           Enabled    Status
----------      ----- ---------- ------------           ---------- ------------              ---------- ----------
OperatingSystem C:        100.00 FullyDecrypted         0          {RecoveryPassword}                   Off
PS C:\Users\Administrator> Enable-BitLocker C: -TpmProtector -SkipHardwareTest | Out-Null
```

En clair, évidemment, `C:` comme le second disque, qui est vide. C'est la première machine qu'un cambrioleur emporterait : elle est légère, elle est près de la fenêtre, et elle contient les copies que Marie se fait « pour aller plus vite ». Sa clé de secours rejoint les autres, avec le **nom du poste** dessus. Une heure et demie plus tard :

```powershell
PS C:\Users\Administrator> Get-BitLockerVolume
VolumeType      Mount CapacityGB VolumeStatus           Encryption KeyProtector              AutoUnlock Protection
                Point                                   Percentage                           Enabled    Status
----------      ----- ---------- ------------           ---------- ------------              ---------- ----------
OperatingSystem C:        100.00 FullyEncrypted         100        {RecoveryPassword, Tpm}              On
Data            D:         50.00 FullyDecrypted         0          {}                                   Off
```

::: info
Pour vingt postes, personne ne recopie vingt feuilles. Dans un domaine, une GPO peut exiger que chaque clé de secours soit rangée dans l'annuaire, à côté du compte de l'ordinateur, comme LAPS l'a fait au chapitre 30 avec les mots de passe.
:::

#### 7. Le contrôle du matin

Le contrôle du chapitre 21 n'a rien dit de tout cela : la règle de pare-feu porte toujours le même nom, et le port 80 est retombé avec la liaison. Il lui manque trois questions, une par bêtise du week-end : un disque sans protection ? un site en clair ? un certificat qui va mourir ?

```powershell
PS C:\Users\Administrator> @'
>> "Disques non proteges     : $((Get-BitLockerVolume | Where-Object ProtectionStatus -ne 'On').MountPoint -join ', ')"
>> "Sites en clair           : $((Get-WebBinding -Protocol http).bindingInformation -join ', ')"
>> "Certificats a renouveler : $((Get-ChildItem Cert:\LocalMachine\My | Where-Object NotAfter -lt (Get-Date).AddDays(30)).Subject -join ', ')"
>> '@ | Set-Content C:\Administration\coffre.ps1
PS C:\Users\Administrator> pwsh -File C:\Administration\coffre.ps1
Disques non proteges     :
Sites en clair           :
Certificats a renouveler :
```

Trois lignes vides. Un contrôle qui ne dit rien peut être content, ou cassé : provoquons une anomalie pour savoir. Nous le confions à une tâche de 6 heures, et nous suspendons `C:`, comme l'a fait le déménageur. Inutile d'attendre demain : `Start-ScheduledTask` lance la tâche tout de suite, exactement comme elle partira la nuit.

```powershell
PS C:\Users\Administrator> $action = New-ScheduledTaskAction -Execute pwsh.exe -Argument "-Command C:\Administration\coffre.ps1 > C:\Administration\coffre.txt"
PS C:\Users\Administrator> $heure = New-ScheduledTaskTrigger -Daily -At 6am
PS C:\Users\Administrator> Register-ScheduledTask -TaskName Arpege-Coffre -Action $action -Trigger $heure -User SYSTEM -RunLevel Highest | Out-Null
PS C:\Users\Administrator> Suspend-BitLocker C: -RebootCount 0 | Out-Null
PS C:\Users\Administrator> Start-ScheduledTask Arpege-Coffre
```

Une minute plus tard, le rapport :

```powershell
PS C:\Users\Administrator> Get-Content C:\Administration\coffre.txt
Disques non proteges     : C:
Sites en clair           :
Certificats a renouveler :
PS C:\Users\Administrator> Resume-BitLocker C: | Out-Null
PS C:\Users\Administrator> pwsh -File C:\Administration\coffre.ps1
Disques non proteges     :
Sites en clair           :
Certificats a renouveler :
PS C:\Users\Administrator> pwsh -File C:\Administration\controle.ps1
Controle du 01/13/2027 10:11:15
Dernier correctif     : KB5073457
Protection active     : True
Age des signatures    : 0 jour(s)
Exclusions            :
Services modifies     :
Ports modifies        :
Regles modifiees      :
Demarrage auto        :
Audit modifie         :
Echecs de connexion   : 2 en 24 h
Journal efface        : 0 fois
Dernier envoi         : il y a 0 minute(s)
```

`Disques non proteges : C:`. Il l'a vu. Nous réactivons la protection, la ligne redevient vide, et le contrôle général du chapitre 21 est satisfait lui aussi : mêmes ports, mêmes règles que sur la photographie.

#### 8. La contre-visite

Marie, depuis la comptabilité :

```powershell
PS C:\Users\Administrator> curl.exe -s -o NUL -w "%{http_code} %{ssl_verify_result}" https://srv-arpege.arpege.lan/
401 0
PS C:\Users\Administrator> curl.exe --connect-timeout 2 http://srv-arpege.arpege.lan/
curl: (7) Failed to connect to srv-arpege.arpege.lan port 80 after 0 ms: Couldn't connect to server
```

`401 0` : le serveur demande qui elle est, et son certificat est bon. Quant à l'adresse sans le `s`, elle ne mène plus nulle part. Et l'adversaire, depuis la rue :

```console
user@pc-pirate:~$ nmap -Pn 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2027-01-13 10:11 UTC
Nmap scan report for 192.168.20.10
Host is up.
All 1000 scanned ports on 192.168.20.10 are in ignored states.
Not shown: 1000 filtered tcp ports (no-response)

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
user@pc-pirate:~$ curl -k --connect-timeout 2 https://192.168.20.10/
curl: (28) Failed to connect to 192.168.20.10 port 443 after 2000 ms: Timeout was reached
```

### Bilan de la partie

| Ce qu'on nous prend | Avant | Maintenant |
|---------------------|-------|------------|
| le disque des archives | dix ans de dossiers | du bruit |
| le disque du système | les comptes, les fichiers | du bruit, la puce est restée sur la carte |
| l'ordinateur de la comptabilité | les copies de Marie | un écran de connexion |
| une conversation avec l'agenda | le mot de passe de Julien | des octets, et le nom du site |

Le chiffrement ne rend personne plus prudent. Il déplace le problème : hier, il fallait protéger des disques et des câbles ; aujourd'hui, il faut protéger **quelques clés**. C'est beaucoup plus petit. C'est aussi beaucoup plus facile à oublier dans un dossier partagé.

La fin du laboratoire est enregistrée dans `labs/34-fin-de-la-partie-8.json`.

::: summary
- Une page rouge ne se contourne pas : on cherche **pourquoi** le certificat a changé.
- `FullyEncrypted` avec `ProtectionStatus : Off`, c'est un disque **suspendu** : la clé est à côté de la serrure.
- Un disque verrouillé fait du bruit et reste sûr. Un disque suspendu se tait et ne l'est plus.
- `Select-String` avec une **forme** retrouve les secrets oubliés dans les fichiers.
- Un secret qui a fui se **remplace** : on ajoute le nouveau, on retire l'ancien, on essaie les deux.
- Les postes se volent plus facilement que les serveurs : ils se chiffrent aussi.
- Un contrôle se teste en provoquant ce qu'il doit voir.
:::
