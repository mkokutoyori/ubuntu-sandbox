## TP : le grand ménage

Cinq chapitres ont passé depuis notre premier état des lieux. Les comptes ont été triés, les mots de passe durcis, le dossier de la comptabilité verrouillé, le partage restreint et chiffré, l'administrateur privé d'accès par le réseau. Il est temps de vérifier que vous savez faire tout cela **seul**, sans le livre ouvert à la bonne page. Même règle qu'au chapitre 4 : l'énoncé d'abord, les indices ensuite, la correction à la fin. Essayez d'abord seul !

### Le cahier des charges

C'est vendredi soir au Cabinet Arpège. Paul Garnier, collaborateur à la comptabilité, quitte le cabinet ce soir. Lundi matin, **Sophie Roux** le remplace. Et le patron, qui a entendu parler d'une comptable ayant écrasé par mégarde les factures de l'an passé, vous demande au passage un dossier d'**archives** que les comptables pourront consulter mais pas modifier.

Votre mission, depuis la console PowerShell de `SRV-ARPEGE` connecté en `Administrator`, et depuis le serveur de sauvegarde `SRV-SAUVEGARDE` pour les essais :

1. **Le départ de Paul.** Vérifiez d'abord que Paul peut encore lire le dossier de la comptabilité. Puis fermez-lui la porte **sans supprimer son compte** : il ne doit plus pouvoir ouvrir de session, et il ne doit plus faire partie du groupe `Comptables`. Prouvez-le par un essai depuis `SRV-SAUVEGARDE`, et retrouvez la trace de cet essai dans le journal de sécurité.
2. **L'arrivée de Sophie.** Créez le compte `sophie` (nom complet « Sophie Roux », description « Comptable »). Essayez d'abord le mot de passe `Sophie2025`, que Sophie aurait bien aimé garder ; puis donnez-lui un mot de passe qui respecte la politique du chapitre 6. Sophie est comptable : elle doit pouvoir lire `clients.csv` dans le partage, et rien de plus que ses collègues.
3. **Les archives.** Créez le dossier `C:\Compta\Archives` et rangez-y `factures-2024.csv`. Les administrateurs y font tout ; les comptables y lisent, et c'est tout. Prouvez-le avec le compte de Sophie : elle doit lire la facture, mais ne pas pouvoir déposer de fichier dans les archives.
4. **Le ménage.** Au fil des chapitres 6 et 9, nous avons laissé traîner des fichiers dans `C:\Windows\Temp`. Faites l'inventaire, dites pourquoi ils posent problème, et supprimez-les.
5. **La contre-visite.** Rejouez les constats du chapitre 4 sur les comptes, les administrateurs, les mots de passe, le partage et SMB. Lesquels des dix défauts sont fermés ?

::: info
Comme au chapitre 7, les essais d'accès se font depuis `SRV-SAUVEGARDE` avec `smbclient` : c'est un vrai client SMB, sur le réseau, qui s'authentifie auprès de `SRV-ARPEGE` exactement comme le ferait le poste de Sophie.
:::

### Indices

- `Disable-LocalUser` désactive un compte ; `Remove-LocalGroupMember` retire un membre d'un groupe ;
- l'événement **4625** du journal `Security` raconte chaque ouverture de session refusée ;
- la politique de mots de passe du cabinet impose **12 caractères** au minimum et la **complexité** ;
- `New-Item -ItemType Directory` crée un dossier, `Move-Item` déplace un fichier ;
- `icacls … /inheritance:r /grant` pose une liste protégée ; le droit `RX` permet de lire et d'exécuter, rien de plus ;
- dans `smbclient`, `cd` change de dossier et `put` dépose un fichier ;
- `Remove-Item` accepte les jokers (`*.inf`, `*.sdb`) ;
- les commandes du chapitre 4 sont toujours là : `Get-LocalUser`, `Get-LocalGroupMember`, `net accounts`, `Get-SmbShareAccess`, `Get-SmbServerConfiguration`.

### Correction

#### 1. Le départ de Paul

Commençons par constater le risque. Ce soir, Paul a rendu son badge, mais son compte, lui, n'est au courant de rien :

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'paul%Le-chat-de-Marie-dort!' -c 'get clients.csv /tmp/clients.csv'
getting file \clients.csv of size 94 as /tmp/clients.csv (940000.0 KiloBytes/sec) (average inf KiloBytes/sec)
```

Paul lit toujours le fichier des clients. Rien d'étonnant : son mot de passe est bon, et il est membre de `Comptables`. Un compte qui survit au départ de son propriétaire est un grand classique des intrusions : personne ne s'en sert, donc personne ne remarque qu'un autre s'en sert.

On le désactive et on le retire du groupe :

```powershell
PS C:\Users\adm-tech> Disable-LocalUser -Name paul
PS C:\Users\adm-tech> Remove-LocalGroupMember -Group Comptables -Member paul
PS C:\Users\adm-tech> Get-LocalUser -Name paul
Name Enabled Description
---- ------- -----------
paul False   Collaborateur
PS C:\Users\adm-tech> Get-LocalGroupMember Comptables
ObjectClass Name             PrincipalSource SID
----------- ----             --------------- ---
User        SRV-ARPEGE\marie Local           BinaryLength=28; AccountDomainSid=BinaryLength=24; Value=S-1-5-21-3623811015-3361044348-30300820; Value=S-1-5-21-3623811015-3361044348-30300820-1006
```

`Enabled False` : le compte existe toujours, mais il ne peut plus ouvrir aucune session. Et `Comptables` ne contient plus que Marie.

::: question
Pourquoi ne pas supprimer le compte de Paul tout de suite ?
:::

Parce qu'un compte **est** son SID (chapitre 5). Les fichiers que Paul a créés lui appartiennent, ses actions sont inscrites dans les journaux sous son SID, et un responsable pourrait avoir besoin de lui rendre l'accès quelques jours pour récupérer un dossier. Supprimé, son SID deviendrait une suite de chiffres orpheline dans les listes de droits et les journaux. La règle des administrateurs prudents : **désactiver le jour du départ, supprimer un mois plus tard**, quand plus personne n'en a besoin.

Vérifions depuis le réseau :

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'paul%Le-chat-de-Marie-dort!' -c 'get clients.csv /tmp/clients.csv'
session setup failed: NT_STATUS_ACCOUNT_DISABLED
```

Le serveur ne se contente pas de refuser : il dit **pourquoi**, `NT_STATUS_ACCOUNT_DISABLED`. Le journal de sécurité garde la même trace :

```powershell
PS C:\Users\adm-tech> (Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1).Message -split "`n" | Select-String 'Account Name|Failure Reason|Status:'
	Account Name:		-
	Account Name:		paul
	Failure Reason:		Account currently disabled.
	Status:			0xC0000072
	Sub Status:		0x0
```

Le statut `0xC0000072` signifie « compte désactivé ». Retenez-le : quelques semaines après un départ, un 4625 avec ce statut veut dire que quelqu'un essaie encore le compte de l'ancien collaborateur. C'est peut-être lui, par habitude ; c'est peut-être quelqu'un qui a récupéré son mot de passe.

#### 2. L'arrivée de Sophie

Sophie aimerait bien garder son mot de passe habituel :

```powershell
PS C:\Users\adm-tech> New-LocalUser -Name sophie -FullName "Sophie Roux" -Description "Comptable" -Password (ConvertTo-SecureString "Sophie2025" -AsPlainText -Force)
New-LocalUser: Unable to update the password. The value provided for the new password does not meet the length, complexity, or history requirements of the domain.
```

Refusé : dix caractères, c'est moins que les douze exigés depuis le chapitre 6. La politique fait son travail sans que vous ayez à surveiller qui choisit quoi. Avec une vraie phrase de passe, tout s'enchaîne :

```powershell
PS C:\Users\adm-tech> New-LocalUser -Name sophie -FullName "Sophie Roux" -Description "Comptable" -Password (ConvertTo-SecureString "Un-bureau-pres-de-la-fenetre!" -AsPlainText -Force) | Out-Null
PS C:\Users\adm-tech> Add-LocalGroupMember -Group Comptables -Member sophie
PS C:\Users\adm-tech> Get-LocalUser -Name paul,sophie | Format-Table Name,Enabled,SID
Name   Enabled SID
----   ------- ---
paul     False BinaryLength=28; AccountDomainSid=BinaryLength=24; Value=S-1-5-21-3623811015-3361044348-30300820; Value=S-1-5-21-3623811015-3361044348-30300820-1007
sophie    True BinaryLength=28; AccountDomainSid=BinaryLength=24; Value=S-1-5-21-3623811015-3361044348-30300820; Value=S-1-5-21-3623811015-3361044348-30300820-1012
PS C:\Users\adm-tech> net user sophie | Select-String "Local Group"
Local Group Memberships      *Users                *Comptables
```

Sophie est membre de `Users` et de `Comptables`, et de rien d'autre : pas d'administration pour une comptable. Regardez aussi son SID, et comparez-le à celui de Paul : le **RID** de Sophie est neuf. Windows ne redonne jamais un RID déjà servi, pas même celui du `stagiaire` supprimé au chapitre 5 ; sans cela, le nouveau venu hériterait en silence de tous les droits accordés à l'ancien.

Sophie lit le fichier des clients depuis le réseau, comme ses collègues :

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'get clients.csv /tmp/clients.csv'
getting file \clients.csv of size 94 as /tmp/clients.csv (940000.0 KiloBytes/sec) (average inf KiloBytes/sec)
root@srv-sauvegarde:~# cat /tmp/clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
```

Remarquez que nous n'avons touché **ni** au partage **ni** aux droits NTFS de `C:\Compta` : Sophie y entre parce qu'elle est dans `Comptables`. C'est tout l'intérêt de donner les droits à des groupes plutôt qu'à des personnes (chapitre 5) : l'arrivée et le départ d'un collaborateur se règlent dans **un seul** endroit.

#### 3. Les archives

On crée le dossier, on y range la facture, puis on remplace l'héritage par une liste protégée :

```powershell
PS C:\Users\adm-tech> New-Item -ItemType Directory -Path C:\Compta\Archives | Out-Null
PS C:\Users\adm-tech> Move-Item C:\Compta\factures-2024.csv C:\Compta\Archives
PS C:\Users\adm-tech> icacls C:\Compta\Archives /inheritance:r /grant "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "Comptables:(OI)(CI)RX"
processed file: C:\Compta\Archives
Successfully processed 1 files; Failed processing 0 files
PS C:\Users\adm-tech> icacls C:\Compta\Archives
C:\Compta\Archives BUILTIN\Administrators:(OI)(CI)(F)
                   NT AUTHORITY\SYSTEM:(OI)(CI)(F)
                   SRV-ARPEGE\Comptables:(OI)(CI)(RX)

Successfully processed 1 files; Failed processing 0 files
PS C:\Users\adm-tech> icacls C:\Compta\Archives\factures-2024.csv
C:\Compta\Archives\factures-2024.csv BUILTIN\Administrators:(I)(F)
                                     NT AUTHORITY\SYSTEM:(I)(F)
                                     SRV-ARPEGE\Comptables:(I)(RX)

Successfully processed 1 files; Failed processing 0 files
```

Lisez bien les deux listes. Sur le dossier, `(OI)(CI)` transmet chaque ligne aux fichiers et aux sous-dossiers, et les comptables n'ont que `(RX)`. Sur la facture, les trois lignes sont marquées `(I)` : elles sont **héritées** du dossier, si bien que tout fichier rangé plus tard dans les archives recevra la même protection, sans que vous ayez à y penser.

Faisons l'essai avec le compte de Sophie, qui lit la facture puis tente de déposer un fichier :

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'cd Archives; get factures-2024.csv /tmp/factures.csv'
getting file \Archives\factures-2024.csv of size 11 as /tmp/factures.csv (110000.0 KiloBytes/sec) (average inf KiloBytes/sec)
root@srv-sauvegarde:~# echo "id;montant" > /tmp/nouveau.csv
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'cd Archives; put /tmp/nouveau.csv nouveau.csv'
NT_STATUS_ACCESS_DENIED opening remote file \Archives\nouveau.csv
```

La lecture passe, le dépôt est refusé. Pourtant, le partage `Compta` accorde `Change` aux comptables (chapitre 8) ! Souvenez-vous : pour un accès par le réseau, Windows applique le **plus restrictif** des deux contrôles, celui du partage et celui de NTFS. Ici, c'est NTFS qui dit non.

#### 4. Le ménage

Faisons l'inventaire :

```powershell
PS C:\Users\adm-tech> Get-ChildItem C:\Windows\Temp | Format-Table Name,Length
Name             Length
----             ------
apres.inf           510
avant.inf           461
complexite.inf      104
complexite.sdb      119
droits.inf         1794
refus-reseau.inf    130
refus-reseau.sdb    145
```

Cinq modèles de sécurité traînent là, laissés par les chapitres 6 et 9, à côté de deux bases `.sdb` que `secedit` a créées pour les appliquer. Ils ne servent plus : la politique qu'ils décrivent est déjà appliquée. Mais ils ne sont pas inoffensifs. Le premier, `avant.inf`, est l'export de la politique **d'origine** :

```powershell
PS C:\Users\adm-tech> Select-String -Path C:\Windows\Temp\avant.inf -Pattern "MinimumPasswordLength|LockoutBadCount"
C:\Windows\Temp\avant.inf:6:MinimumPasswordLength = 0
C:\Windows\Temp\avant.inf:9:LockoutBadCount = 0
```

C'est une machine à remonter le temps. Un collègue pressé qui le passe à `secedit /configure`, et le serveur retrouve en une seconde ses mots de passe vides et son verrouillage absent. Quant à `refus-reseau.inf` et `droits.inf`, ils décrivent à qui veut les lire qui a le droit d'entrer et comment. Un modèle de sécurité se range avec la documentation de l'administrateur, pas dans un dossier temporaire du serveur :

```powershell
PS C:\Users\adm-tech> Remove-Item C:\Windows\Temp\*.inf,C:\Windows\Temp\*.sdb
PS C:\Users\adm-tech> (Get-ChildItem C:\Windows\Temp | Measure-Object).Count
0
```

#### 5. La contre-visite

Rejouons les constats du chapitre 4 :

```powershell
PS C:\Users\adm-tech> Get-LocalUser | Where-Object Enabled | Format-Table Name
Name
----
Administrator
marie
adm-tech
julien
sophie
PS C:\Users\adm-tech> Get-LocalGroupMember Administrators | Format-Table Name
Name
----
SRV-ARPEGE\Administrator
SRV-ARPEGE\adm-tech
PS C:\Users\adm-tech> net accounts | Select-String "Minimum password length|Lockout threshold"
Minimum password length:                              12
Lockout threshold:                                    5
PS C:\Users\adm-tech> Get-SmbShareAccess -Name Compta
Name   ScopeName AccountName    AccessControlType AccessRight
----   --------- -----------    ----------------- -----------
Compta *         Administrators Allow             Full
Compta *         Comptables     Allow             Change
PS C:\Users\adm-tech> Get-SmbServerConfiguration | Format-List EnableSMB1Protocol,RequireSecuritySignature
EnableSMB1Protocol       : False
RequireSecuritySignature : True
```

Plus aucun compte oublié n'est actif ; deux administrateurs seulement, dont un compte nominatif ; douze caractères minimum et un verrouillage après cinq essais ; un partage réservé aux comptables, chiffré, avec une signature exigée. Reprenons notre tableau :

| N° | Défaut | Gravité | État |
|----|--------|---------|------|
| 1 | Un compte oublié (`stagiaire`) est encore actif | élevée | **fermé** (chapitre 5) |
| 2 | Trop de comptes administrateurs | critique | **fermé** (chapitres 5 et 9) |
| 3 | Aucune exigence sur les mots de passe, aucun verrouillage | critique | **fermé** (chapitre 6) |
| 4 | Le partage `Compta` est ouvert à tous en contrôle total | critique | **fermé** (chapitres 7 et 8) |
| 5 | Cinq ports ouverts à tout le réseau | élevée | ouvert : chapitres 15 et 16 |
| 6 | Pare-feu qui laisse tout entrer par défaut | critique | ouvert : chapitre 16 |
| 7 | Échanges SMB non signés | moyenne | **fermé** (chapitre 8) |
| 8 | Bureau à distance ouvert à tous | élevée | ouvert : chapitres 11 et 12 |
| 9 | Audit incomplet | moyenne | ouvert : chapitre 24 |
| 10 | Journaux ni surveillés ni exportés | moyenne | ouvert : chapitre 25 |

Cinq défauts sur dix sont fermés, dont trois des quatre critiques. Le serveur n'est pas encore sûr : un pare-feu qui laisse tout entrer, c'est une maison dont on a changé les serrures sans fermer les fenêtres. Ce sera l'objet des parties suivantes, en commençant par la façon dont l'administrateur, lui, entre sur le serveur.

::: warning
Le départ d'un collaborateur est un moment de sécurité, pas seulement de ressources humaines. Demandez qu'on vous prévienne **avant** le départ, pas une semaine après : le soir même, le compte doit être désactivé, ses appartenances retirées et ses sessions fermées.
:::

::: summary
- Le jour d'un départ : on **désactive** le compte (`Disable-LocalUser`) et on le retire de ses groupes ; on ne le **supprime** qu'un mois plus tard, quand son SID n'est plus utile à personne.
- Un essai sur un compte désactivé laisse un **4625** de statut `0xC0000072` ; à surveiller après chaque départ.
- La politique de mots de passe s'applique à la création du compte : pas besoin de vérifier à la main.
- Donner les droits à des **groupes** : l'arrivée de Sophie s'est réglée par une seule appartenance, sans toucher au partage ni à NTFS.
- Un dossier en lecture seule pour un groupe : `icacls /inheritance:r` et `(OI)(CI)(RX)` ; les fichiers rangés dedans héritent de la protection.
- Un modèle de sécurité oublié dans un dossier temporaire est une fuite d'information et un risque de retour en arrière : on le range ailleurs, ou on le supprime.
- Cinq défauts sur dix sont fermés ; le pare-feu, les ports, le Bureau à distance, l'audit et les journaux restent à traiter.
:::
