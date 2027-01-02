## La fin d'un vieux mot de passe

Vous souvenez-vous d'une réplique du chapitre 13 ? « Attendez, `Arpege2020` ? On ne l'avait pas changé, celui-là ? » Sur le serveur, si. Sur les postes, non. Le compte `Administrator` de `PC-ADMIN` et celui de `PC-COMPTA` ont toujours le même mot de passe, qui figure dans l'avant-propos de ce livre, deuxième ligne de la liste des bêtises.

Voyons ce que cela permet.

### Un poste ouvre l'autre

Imaginez qu'une pièce jointe ait piégé le poste de la comptabilité. Le pirate y trouve le mot de passe de l'administrateur local. Son premier réflexe : l'essayer chez le voisin.

```powershell
PS C:\Users\Administrator> net use \\PC-ADMIN\C$ /user:PC-ADMIN\Administrator Arpege2020
The command completed successfully.
PS C:\Users\Administrator> Get-ChildItem \\PC-ADMIN\C$\Users
    Directory: \\PC-ADMIN\C$\Users

Mode                 LastWriteTime         Length Name
----                 -------------         ------ ----
d----          12/21/2026  8:10 AM                Administrator
d----          12/21/2026  8:10 AM                alice
d----          12/21/2026  8:10 AM                bob
d----          12/21/2026  8:10 AM                carl
d----          12/21/2026  8:10 AM                dave
d----          12/21/2026  8:10 AM                Default
d----          12/21/2026  8:10 AM                Public
d----           1/12/2027  7:35 AM                User
PS C:\Users\Administrator> net use \\PC-ADMIN\C$ /delete
\\PC-ADMIN\C$ was deleted successfully.
```

Il se promène dans le disque de `PC-ADMIN`, le poste d'où l'on administre tout. Aucune faille, aucun virus : une clé qui ouvre deux portes. Cette technique porte un nom, le **mouvement latéral**, et c'est ainsi qu'un incident sur un poste devient un incident sur une entreprise. Le pirate n'a même pas toujours besoin du mot de passe : l'empreinte rangée dans la SAM lui suffit.

::: question
Il n'y a qu'à mettre un mot de passe différent sur chaque poste !
:::

Exactement. Mais qui va les inventer, les noter, les changer tous les mois ? Vous connaissez la fin de l'histoire : un fichier `mots-de-passe.xlsx` sur un partage. La consigne est bonne, il lui manque quelqu'un de patient pour l'appliquer.

### LAPS

Ce quelqu'un s'appelle **LAPS**, *Local Administrator Password Solution*, et il est livré avec Windows. Son principe tient en quatre phrases :

1. chaque poste **invente** un long mot de passe au hasard pour son administrateur local ;
2. il le **dépose** dans l'annuaire, chiffré, dans la fiche de son propre compte d'ordinateur ;
3. il le **change** tout seul, à intervalle régulier ;
4. seules les personnes que vous désignez peuvent le **lire**.

Personne ne connaît ce mot de passe, et personne n'a besoin de le connaître avant le jour où il faudra s'en servir.

### Préparer l'annuaire

La fiche d'un ordinateur n'a pas de case « mot de passe LAPS ». Il faut en ajouter, et donc modifier le **schéma**, c'est-à-dire la définition même de ce que l'annuaire sait ranger :

```powershell
PS C:\Users\Administrator> Get-Command -Module LAPS
CommandType     Name                                               Version    Source
-----------     ----                                               -------    ------
Cmdlet          Find-LapsADExtendedRights                                     LAPS
Cmdlet          Get-LapsADPassword                                            LAPS
Cmdlet          Invoke-LapsPolicyProcessing                                   LAPS
Cmdlet          Reset-LapsPassword                                            LAPS
Cmdlet          Set-LapsADComputerSelfPermission                              LAPS
Cmdlet          Set-LapsADPasswordExpirationTime                              LAPS
Cmdlet          Set-LapsADReadPasswordPermission                              LAPS
Cmdlet          Set-LapsADResetPasswordPermission                             LAPS
Cmdlet          Update-LapsADSchema                                           LAPS
PS C:\Users\Administrator> Update-LapsADSchema -Confirm:$false -Verbose
VERBOSE: The 'ms-LAPS-PasswordExpirationTime' schema attribute needs to be added to the AD schema.
VERBOSE: The 'ms-LAPS-Password' schema attribute needs to be added to the AD schema.
VERBOSE: The 'ms-LAPS-EncryptedPassword' schema attribute needs to be added to the AD schema.
VERBOSE: The 'ms-LAPS-EncryptedPasswordHistory' schema attribute needs to be added to the AD schema.
VERBOSE: The 'ms-LAPS-EncryptedDSRMPassword' schema attribute needs to be added to the AD schema.
VERBOSE: The 'ms-LAPS-EncryptedDSRMPasswordHistory' schema attribute needs to be added to the AD schema.
```

::: warning
Une modification de schéma concerne toute la forêt et ne s'annule pas. C'est sans danger ici, puisque c'est Microsoft qui l'a écrite, mais on ne le fait jamais à la légère, ni un vendredi soir.
:::

Les cases existent. Qui a le droit d'y écrire ? L'ordinateur lui-même, et seulement dans **sa** fiche :

```powershell
PS C:\Users\Administrator> Set-LapsADComputerSelfPermission -Identity 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan'
Name   DistinguishedName
----   -----------------
Postes OU=Postes,OU=Cabinet,DC=arpege,DC=lan
```

Et qui a le droit de lire ? C'est la question la plus importante du chapitre. Un tiroir plein de mots de passe d'administrateur mérite qu'on regarde qui en a la clé :

```powershell
PS C:\Users\Administrator> Find-LapsADExtendedRights -Identity 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan' | Format-List
ObjectDN             : OU=Postes,OU=Cabinet,DC=arpege,DC=lan
ExtendedRightHolders : {NT AUTHORITY\SYSTEM, ARPEGE\Domain Admins}
```

Le système et les administrateurs du domaine : personne d'autre. Nous voulons y ajouter le support, puisque c'est lui qui dépanne les postes (chapitre 28) :

```powershell
PS C:\Users\Administrator> Set-LapsADReadPasswordPermission -Identity 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan' -AllowedPrincipals ARPEGE\GG-Support | Out-Null
PS C:\Users\Administrator> Find-LapsADExtendedRights -Identity 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan' | Format-List
ObjectDN             : OU=Postes,OU=Cabinet,DC=arpege,DC=lan
ExtendedRightHolders : {NT AUTHORITY\SYSTEM, ARPEGE\Domain Admins, ARPEGE\GG-Support}
```

::: info
Dans un vieil annuaire, `Find-LapsADExtendedRights` réserve parfois des surprises : un groupe de stagiaires de 2014 qui avait reçu « tous les droits » sur les postes. C'est pourquoi on lance cette commande **avant** de déposer le premier mot de passe.
:::

### La stratégie

Comment dire à tous les postes de se servir de LAPS ? Vous avez la réponse depuis le chapitre 29 :

```powershell
PS C:\Users\Administrator> New-GPO 'Postes - LAPS' | New-GPLink -Target 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan' | Out-Null
PS C:\Users\Administrator> Set-GPRegistryValue 'Postes - LAPS' -Key 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS' -ValueName BackupDirectory -Type DWord -Value 2 | Out-Null
PS C:\Users\Administrator> Set-GPRegistryValue 'Postes - LAPS' -Key 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS' -ValueName PasswordAgeDays -Type DWord -Value 30 | Out-Null
PS C:\Users\Administrator> Set-GPRegistryValue 'Postes - LAPS' -Key 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS' -ValueName PasswordLength -Type DWord -Value 20 | Out-Null
PS C:\Users\Administrator> Set-GPRegistryValue 'Postes - LAPS' -Key 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS' -ValueName ADPasswordEncryptionPrincipal -Type String -Value 'ARPEGE\GG-Support' | Out-Null
PS C:\Users\Administrator> Get-GPRegistryValue 'Postes - LAPS' -Key 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS'
FullKeyPath : HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS
Hive        : LocalMachine
KeyPath     : SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS
ValueName   : BackupDirectory
Type        : DWord
Value       : 2
PolicyState : Set

FullKeyPath : HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS
Hive        : LocalMachine
KeyPath     : SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS
ValueName   : PasswordAgeDays
Type        : DWord
Value       : 30
PolicyState : Set

FullKeyPath : HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS
Hive        : LocalMachine
KeyPath     : SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS
ValueName   : PasswordLength
Type        : DWord
Value       : 20
PolicyState : Set

FullKeyPath : HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS
Hive        : LocalMachine
KeyPath     : SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\LAPS
ValueName   : ADPasswordEncryptionPrincipal
Type        : String
Value       : ARPEGE\GG-Support
PolicyState : Set
```

Remarquez la première ligne : `New-GPO … | New-GPLink …` crée la stratégie et la lie dans la foulée. Impossible d'oublier le lien. Les quatre réglages :

| Valeur | Sens |
|--------|------|
| `BackupDirectory` à 2 | déposer le mot de passe dans Active Directory |
| `PasswordAgeDays` à 30 | en changer tous les trente jours |
| `PasswordLength` à 20 | vingt caractères |
| `ADPasswordEncryptionPrincipal` | le chiffrer pour `GG-Support` : même quelqu'un qui volerait la base de l'annuaire ne lirait rien |

Les postes l'appliquent :

```powershell
PS C:\Users\Administrator> gpupdate /force
Updating policy...

Computer Policy update has completed successfully.
User Policy update has completed successfully.
PS C:\Users\Administrator> Get-WinEvent -LogName 'Microsoft-Windows-LAPS/Operational' | Format-Table Id,Message
   Id Message
   -- -------
10004 LAPS policy processing succeeded.
10020 LAPS successfully updated the local admin account with the new password.
10018 LAPS successfully updated Active Directory with the new password.
10021 The current LAPS policy is configured as follows:
10003 LAPS policy processing is now starting.
```

Le journal de LAPS se lit de bas en haut : il commence (10003), rappelle sa politique (10021), dépose le nouveau mot de passe dans l'annuaire (10018), et **ensuite seulement** le met en place sur le compte (10020). L'ordre compte : dans l'autre sens, une coupure de réseau au mauvais moment laisserait un poste avec un mot de passe que personne ne connaît.

Le poste d'administration suit le même chemin, sans attendre ses 90 minutes :

```powershell
PS C:\Users\Administrator> gpupdate /force
Updating policy...

Computer Policy update has completed successfully.
User Policy update has completed successfully.
```

### Se servir du mot de passe

Le poste de Marie a perdu le réseau, il faut ouvrir une session locale. Le dépanneur demande la clé :

```powershell
PS C:\Users\Administrator> runas /user:ARPEGE\depannage powershell
Enter the password for ARPEGE\depannage:
Attempting to start powershell as user "ARPEGE\depannage" ...
PowerShell 7.6.0
PS C:\Users\depannage> Get-LapsADPassword PC-COMPTA -AsPlainText
ComputerName        : PC-COMPTA
DistinguishedName   : CN=PC-COMPTA,OU=Postes,OU=Cabinet,DC=arpege,DC=lan
Account             : Administrator
Password            : woj9X7g{$Yzvz$}IcO+Y
PasswordUpdateTime  : 1/12/2027 7:36:55 AM
ExpirationTimestamp : 2/11/2027 7:36:55 AM
Source              : EncryptedPassword
DecryptionStatus    : Success
AuthorizedDecryptor : ARPEGE\GG-Support
PS C:\Users\depannage> exit
```

Vingt caractères tirés au hasard, valables jusqu'à la date indiquée. Le vôtre est différent du mien, évidemment : c'est tout l'intérêt. Et si Marie essaie, par curiosité ?

```powershell
PS C:\Users\Administrator> runas /user:ARPEGE\marie powershell
Enter the password for ARPEGE\marie:
Attempting to start powershell as user "ARPEGE\marie" ...
PowerShell 7.6.0
PS C:\Users\marie> Get-LapsADPassword PC-COMPTA -AsPlainText
Get-LapsADPassword: Access is denied.
PS C:\Users\marie> exit
```

Refusé. Plus surprenant : `ARPEGE\Administrator` lui-même obtiendrait une fiche sans mot de passe, avec la mention `Unauthorized`. Nous avons chiffré pour `GG-Support`, et l'administrateur du domaine n'en fait pas partie. Chacun son étage.

Retour chez notre pirate, toujours sur le poste de la comptabilité, avec sa vieille clé :

```powershell
PS C:\Users\Administrator> net use \\PC-ADMIN\C$ /user:PC-ADMIN\Administrator Arpege2020
System error 1326 has occurred.

The user name or password is incorrect.
```

`Arpege2020` est mort. Même s'il vole le nouveau mot de passe de `PC-COMPTA`, celui-ci n'ouvrira que `PC-COMPTA`. Le mouvement latéral s'arrête à la porte du bureau.

Vérifions que la bonne clé, elle, fonctionne. Au moment de la question, collez le mot de passe que `Get-LapsADPassword` vous a donné :

```powershell
PS C:\Users\Administrator> runas /user:PC-COMPTA\Administrator powershell
Enter the password for PC-COMPTA\Administrator:
Attempting to start powershell as user "PC-COMPTA\Administrator" ...
PowerShell 7.6.0
PS C:\Users\Administrator> whoami
PC-COMPTA\Administrator
PS C:\Users\Administrator> exit
```

### Après le dépannage

Le mot de passe a servi : le dépanneur l'a vu, l'a peut-être noté sur un papier. Il faut le jeter. Depuis `SRV-DOMAINE`, on avance simplement sa date de péremption :

```powershell
PS C:\Users\Administrator> Set-LapsADPasswordExpirationTime PC-COMPTA
DistinguishedName                                  Status
-----------------                                  ------
CN=PC-COMPTA,OU=Postes,OU=Cabinet,DC=arpege,DC=lan PasswordReset
```

`PC-COMPTA` le découvrira à son prochain passage. LAPS passe toutes les heures, mais on peut le presser :

```powershell
PS C:\Users\Administrator> Invoke-LapsPolicyProcessing
PS C:\Users\Administrator> Get-WinEvent -LogName 'Microsoft-Windows-LAPS/Operational' -MaxEvents 5 | Format-Table Id,TimeCreated
   Id TimeCreated
   -- -----------
10004 1/12/2027 7:36:55 AM
10020 1/12/2027 7:36:55 AM
10018 1/12/2027 7:36:55 AM
10021 1/12/2027 7:36:55 AM
10003 1/12/2027 7:36:55 AM
```

Nouveau mot de passe, trente jours devant lui. Le papier du dépanneur ne vaut plus rien.

Et pour savoir si tout le parc est couvert, un tableau, **sans** aucun mot de passe dedans :

```powershell
PS C:\Users\Administrator> Get-ADComputer -Filter * -SearchBase 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan' | ForEach-Object { Get-LapsADPassword $_.Name } | Format-Table ComputerName,PasswordUpdateTime,ExpirationTimestamp
ComputerName PasswordUpdateTime   ExpirationTimestamp
------------ ------------------   -------------------
PC-COMPTA    1/12/2027 7:36:55 AM 2/11/2027 7:36:55 AM
PC-ADMIN     1/12/2027 7:36:55 AM 2/11/2027 7:36:55 AM
```

Une ligne sans date, dans un tel tableau, serait un poste que LAPS n'a jamais visité, donc un poste qui ouvre peut-être encore avec `Arpege2020`.

::: info
LAPS sait aussi gérer le compte de restauration des contrôleurs de domaine, celui du chapitre 27 (`ADBackupDSRMPassword`). Pour un compte d'administrateur renommé ou supplémentaire, le réglage `AdministratorAccountName` indique lequel surveiller.
:::

### Les comptes locaux, au fond

Une dernière question se pose : à quoi sert encore le compte local `Administrator`, maintenant que le support a `GG-Support` ? À un seul moment, celui où le poste **ne joint plus le domaine** : carte réseau en panne, câble coupé, relation de confiance rompue. C'est une issue de secours. On la garde fermée, avec une clé unique, et on vérifie de temps en temps qu'elle s'ouvre.

### À vous de jouer

**Périmé, et alors ?** Le technicien a utilisé le mot de passe de `PC-ADMIN` au téléphone, dans le train. Il faut le changer. Sur le contrôleur, vous le déclarez périmé, puis vous le relisez aussitôt :

```powershell
PS C:\Users\Administrator> Get-LapsADPassword PC-ADMIN | Format-List ComputerName,PasswordUpdateTime,ExpirationTimestamp
ComputerName        : PC-ADMIN
PasswordUpdateTime  : 1/12/2027 7:36:55 AM
ExpirationTimestamp : 2/11/2027 7:36:55 AM
PS C:\Users\Administrator> Set-LapsADPasswordExpirationTime PC-ADMIN
DistinguishedName                                 Status
-----------------                                 ------
CN=PC-ADMIN,OU=Postes,OU=Cabinet,DC=arpege,DC=lan PasswordReset
PS C:\Users\Administrator> Get-LapsADPassword PC-ADMIN | Format-List ComputerName,PasswordUpdateTime,ExpirationTimestamp
ComputerName        : PC-ADMIN
PasswordUpdateTime  : 1/12/2027 7:36:55 AM
ExpirationTimestamp : 1/12/2027 7:37:55 AM
```

Quelqu'un qui a entendu l'ancien mot de passe peut-il encore entrer, à cet instant ? Comment le savez-vous ? Faites le nécessaire pour que ce soit non.

### Correction

**Périmé, et alors ?** Oui, il peut encore entrer. Regardez `PasswordUpdateTime` : la date n'a pas bougé. Seule `ExpirationTimestamp` a changé. Vous avez collé une étiquette « à changer » dans l'annuaire, et l'annuaire ne change jamais le mot de passe d'un poste. C'est le **poste** qui s'en charge, quand il fait son tour. S'il est éteint, ou dans une valise, rien ne se passe.

Ne l'attendons pas :

```powershell
PS C:\Users\Administrator> Invoke-LapsPolicyProcessing
```

Silencieux, comme d'habitude. Le contrôleur, lui, a la réponse :

```powershell
PS C:\Users\Administrator> Get-LapsADPassword PC-ADMIN | Format-List ComputerName,PasswordUpdateTime,ExpirationTimestamp
ComputerName        : PC-ADMIN
PasswordUpdateTime  : 1/12/2027 7:37:55 AM
ExpirationTimestamp : 2/11/2027 7:37:55 AM
```

La date est neuve, et l'échéance repart pour trente jours. L'ancien mot de passe ne vaut plus rien.

L'erreur est de confondre l'**ordre** et le **travail**. Une commande qui réussit sur le contrôleur prouve que la demande est partie ; pour savoir si elle est exécutée, on regarde `PasswordUpdateTime`. C'est vrai pour LAPS, pour les stratégies de groupe, et un peu aussi pour les collègues.

::: summary
- Le même mot de passe d'administrateur local sur tous les postes permet le **mouvement latéral** : un poste piégé ouvre tous les autres.
- **LAPS** donne à chaque machine un mot de passe unique, aléatoire, renouvelé, rangé chiffré dans l'annuaire.
- Ordre des opérations : `Update-LapsADSchema`, `Set-LapsADComputerSelfPermission`, contrôle avec `Find-LapsADExtendedRights`, lecture pour le support, puis une **GPO**.
- `Get-LapsADPassword -AsPlainText` lit le mot de passe, si l'on fait partie des lecteurs.
- Après usage, `Set-LapsADPasswordExpirationTime` le périme.
- Le compte local n'est plus qu'une **issue de secours**, pour le jour où le domaine est injoignable.
:::
