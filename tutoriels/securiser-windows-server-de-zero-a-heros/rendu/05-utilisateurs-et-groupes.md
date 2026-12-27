# Partie 2 : Les comptes et les droits {.part}

::: part-intro
Un serveur, c'est d'abord une affaire de personnes : qui a le droit d'entrer, avec quelle clé, et pour aller où. Dans cette partie, nous allons découvrir ce qu'est vraiment un compte sous Windows, imposer de vrais mots de passe, comprendre les droits sur les fichiers (NTFS) et sur les partages (SMB), et découvrir les privilèges qui font d'un compte un administrateur. Nous finirons par un grand ménage dans les comptes du cabinet. Le laboratoire de départ de cette partie est `labs/00-cabinet.json`.
:::

## Utilisateurs et groupes

Imaginez un immeuble de bureaux. À l'accueil, un registre liste toutes les personnes qui travaillent dans le bâtiment, chacune avec un badge numéroté. Le badge ouvre certaines portes et pas d'autres ; on peut aussi appartenir à un service (la comptabilité, la direction), qui donne accès à des salles communes.

Windows fonctionne exactement ainsi. Le registre s'appelle la **base SAM** (*Security Accounts Manager*), les badges sont des **SID** (des numéros de sécurité), et les services sont des **groupes**. Dans ce chapitre, nous allons ouvrir ce registre, comprendre ce qu'il contient, puis faire le ménage dans les comptes du cabinet.

Toutes les commandes de ce chapitre se tapent sur `SRV-ARPEGE`, dans PowerShell, en `Administrator`.

### Comptes locaux et comptes de domaine

Il existe deux sortes de comptes sous Windows :

- les **comptes locaux**, enregistrés dans la base SAM d'**une seule machine**. Le compte `marie` de `SRV-ARPEGE` n'existe que sur `SRV-ARPEGE` : sur le poste de Marie, c'est un autre compte, qui porte peut-être le même nom, mais qui n'a rien à voir ;
- les **comptes de domaine**, enregistrés dans un annuaire central, **Active Directory**, et valables sur toutes les machines de l'entreprise.

Le cabinet n'a pas encore de domaine : tous ses comptes sont locaux. Nous créerons un domaine dans la partie 7, et vous verrez que tout ce que nous apprenons ici reste vrai.

### Le registre des comptes

Commençons par lister les comptes, avec leur **SID** :

```powershell
PS C:\> Get-LocalUser | Format-Table Name,Enabled,SID
Name           Enabled SID
----           ------- ---
Administrator     True S-1-5-21-3623811015-3361044348-30300820-500
DefaultAccount   False S-1-5-21-3623811015-3361044348-30300820-503
Guest            False S-1-5-21-3623811015-3361044348-30300820-501
marie             True S-1-5-21-3623811015-3361044348-30300820-1006
paul              True S-1-5-21-3623811015-3361044348-30300820-1007
stagiaire         True S-1-5-21-3623811015-3361044348-30300820-1008
```

Un SID ressemble à `S-1-5-21-3623811015-3361044348-30300820-1006`. C'est long, mais ça se lit très bien :

| Morceau | Signification |
|---------|---------------|
| `S-1` | « ceci est un SID », version 1 |
| `5` | délivré par l'autorité « NT » (Windows lui-même) |
| `21-3623811015-3361044348-30300820` | l'identifiant **unique de cette machine**, tiré au hasard à l'installation |
| `1006` | le **RID** (*relative identifier*), le numéro du compte sur cette machine |

Les comptes que Windows crée lui-même ont des RID fixes : **500** pour l'administrateur intégré, **501** pour l'invité, **503** pour `DefaultAccount`. Les comptes créés ensuite commencent à 1000.

::: remember
Pour Windows, un compte **est** son SID. Le nom n'est qu'une étiquette pour les humains. Les droits sur les fichiers, les appartenances aux groupes, tout est enregistré avec le SID. Si vous supprimez un compte et en recréez un du même nom, il aura un **autre** SID, et n'aura aucun des droits de l'ancien.
:::

Pour tout savoir d'un compte, la vieille commande `net user` reste imbattable :

```powershell
PS C:\> net user marie
User name                    marie
Full Name                    Marie Lefort
Comment                      Comptable
User's comment
Country/region code          000 (System Default)
Account active               Yes
Account expires              Never

Password last set            12/21/2026 8:10:00 AM
Password expires             2/1/2027 8:10:00 AM
Password changeable          12/21/2026 8:10:00 AM
Password required            Yes
User may change password     Yes

Workstations allowed         All
Logon script
User profile
Home directory
Last logon                   Never

Logon hours allowed          All

Local Group Memberships      *Administrators       *Users
Global Group memberships     *None
The command completed successfully.
```

On y voit son nom complet, son commentaire, s'il est actif, quand son mot de passe a été changé et quand il expire, et, tout en bas, les **groupes** dont il est membre.

### Les comptes intégrés

Trois comptes existent sur toute machine Windows sans que personne ne les ait créés :

- **`Administrator`** (RID 500) : l'administrateur intégré. Il ne peut pas être supprimé, et c'est pour cela qu'il est la **première cible** des robots : son nom est connu d'avance, il ne reste qu'à deviner le mot de passe ;
- **`Guest`** (RID 501) : le compte invité, qui permet d'entrer sans mot de passe. Il est désactivé par défaut, et doit le rester ;
- **`DefaultAccount`** (RID 503) : un compte technique utilisé par le système, désactivé lui aussi.

### Les groupes

Un **groupe** rassemble plusieurs comptes pour leur donner des droits en commun. Plutôt que d'accorder à Marie, puis à Paul, puis à la prochaine recrue l'accès au dossier de la compta, on l'accorde une fois pour toutes à un groupe « Comptables » et on y range les personnes.

```powershell
PS C:\> Get-LocalGroup | Format-Table Name,SID
Name                            SID
----                            ---
Administrators                  S-1-5-32-544
Backup Operators                S-1-5-32-551
Event Log Readers               S-1-5-32-573
Guests                          S-1-5-32-546
Network Configuration Operators S-1-5-32-556
Performance Log Users           S-1-5-32-559
Power Users                     S-1-5-32-547
Remote Desktop Users            S-1-5-32-555
Remote Management Users         S-1-5-32-580
Users                           S-1-5-32-545
```

Les groupes intégrés ont des SID **identiques sur toutes les machines Windows du monde** : `S-1-5-32-544`, c'est `Administrators` partout. Le `32` désigne le domaine fictif `BUILTIN`, « intégré ». Les plus importants :

| Groupe | SID | Ce qu'il permet |
|--------|-----|-----------------|
| `Administrators` | `S-1-5-32-544` | **tout** : installer, configurer, lire tous les fichiers, changer les droits |
| `Users` | `S-1-5-32-545` | utiliser la machine, sans rien pouvoir casser |
| `Guests` | `S-1-5-32-546` | comme `Users`, en plus restreint |
| `Remote Desktop Users` | `S-1-5-32-555` | se connecter par le Bureau à distance |
| `Event Log Readers` | `S-1-5-32-573` | lire les journaux d'événements |

Revoyons qui a les pleins pouvoirs sur notre serveur :

```powershell
PS C:\> Get-LocalGroupMember Administrators
ObjectClass Name                     PrincipalSource SID
----------- ----                     --------------- ---
User        SRV-ARPEGE\Administrator Local           S-1-5-21-3623811015-3361044348-30300820-500
User        SRV-ARPEGE\marie         Local           S-1-5-21-3623811015-3361044348-30300820-1006
User        SRV-ARPEGE\stagiaire     Local           S-1-5-21-3623811015-3361044348-30300820-1008
```

C'est le défaut n°2 de notre état des lieux. Corrigeons-le.

### Se débarrasser d'un compte oublié

Commençons par le stagiaire. Le bon réflexe n'est **pas** de supprimer le compte tout de suite, mais de le **désactiver** : il ne peut plus servir, mais il existe encore. Si l'on découvre la semaine suivante qu'un fichier important lui appartenait, ou qu'une tâche planifiée (un programme que Windows lance tout seul, à heure fixe) tournait sous son nom, on pourra le réactiver le temps de régler le problème.

```powershell
PS C:\> Disable-LocalUser -Name stagiaire
PS C:\> Get-LocalUser -Name stagiaire
Name      Enabled Description
----      ------- -----------
stagiaire False   Compte oublie
```

La colonne `Enabled` est passée à `False`. Dans une entreprise, on attend en général quelques semaines, puis on supprime :

```powershell
PS C:\> Remove-LocalUser -Name stagiaire
PS C:\> net user stagiaire
The user name could not be found.

More help is available by typing NET HELPMSG 2221.
```

`net user` ne trouve plus le compte : il a disparu de la base SAM, avec son SID.

::: warning
Une suppression est **définitive**. Recréer un compte `stagiaire` produirait un SID différent, sans aucun des droits de l'ancien. C'est voulu : c'est ce qui empêche un nouveau venu d'hériter, par une simple homonymie, des accès d'un ancien employé.
:::

### Retirer les pleins pouvoirs

Marie est comptable. Elle n'a besoin d'administrer ni le pare-feu, ni les comptes, ni les journaux. Retirons-la du groupe des administrateurs :

```powershell
PS C:\> Remove-LocalGroupMember -Group Administrators -Member marie
PS C:\> Get-LocalGroupMember Administrators
ObjectClass Name                     PrincipalSource SID
----------- ----                     --------------- ---
User        SRV-ARPEGE\Administrator Local           S-1-5-21-3623811015-3361044348-30300820-500
```

Il ne reste plus que le compte `Administrator`. Mais Marie doit continuer à travailler sur les fichiers de la compta ! Créons pour cela un groupe dédié, et rangeons-y le personnel concerné :

```powershell
PS C:\> New-LocalGroup -Name Comptables -Description "Personnel de la comptabilite"
Name       Description
----       -----------
Comptables Personnel de la comptabilite
PS C:\> Add-LocalGroupMember -Group Comptables -Member marie,paul
PS C:\> Get-LocalGroupMember Comptables
ObjectClass Name             PrincipalSource SID
----------- ----             --------------- ---
User        SRV-ARPEGE\marie Local           S-1-5-21-3623811015-3361044348-30300820-1006
User        SRV-ARPEGE\paul  Local           S-1-5-21-3623811015-3361044348-30300820-1007
```

Au chapitre 7, nous donnerons à ce groupe, et à lui seul, l'accès au dossier `C:\Compta`. C'est le principe du moindre privilège appliqué à la lettre : Marie et Paul auront accès aux fichiers de la compta, et à rien d'autre.

### Un compte nominatif pour administrer

Reste une question : **qui** administre le serveur ? Aujourd'hui, c'est « `Administrator` », c'est-à-dire n'importe qui connaissant son mot de passe. Le jour où quelque chose tourne mal, le journal dira « `Administrator` a supprimé le dossier », et personne ne saura qui était derrière le clavier.

La bonne pratique est de donner à chaque administrateur **son propre compte**, à son nom, et de garder l'administrateur intégré comme compte de secours, avec un mot de passe très long rangé dans un coffre. Créons votre compte, à vous, le technicien du cabinet :

```powershell
PS C:\> New-LocalUser -Name adm-tech -FullName "Technicien du cabinet" -Description "Compte d'administration nominatif" -Password (ConvertTo-SecureString "Cle-du-placard-a-balais-42" -AsPlainText -Force)
Name     Enabled Description
----     ------- -----------
adm-tech True    Compte d'administration nominatif
PS C:\> Add-LocalGroupMember -Group Administrators -Member adm-tech
```

Désormais, les journaux sauront distinguer vos actions de celles d'un éventuel intrus qui aurait trouvé le mot de passe de `Administrator`.

::: info
On recommande souvent, en plus, de **renommer** le compte `Administrator`, pour que les robots ne connaissent pas d'avance la moitié de l'équation. C'est utile, mais c'est une protection faible : le RID 500 trahit le compte quel que soit son nom. Si vous y tenez, `Rename-LocalUser` s'en charge, et la ligne `NewAdministratorName` que vous verrez au chapitre suivant garde la trace du nouveau nom.
:::

Vérifions le résultat final :

```powershell
PS C:\> Get-LocalGroupMember Administrators | Format-Table Name
Name
----
SRV-ARPEGE\Administrator
SRV-ARPEGE\adm-tech
PS C:\> net user paul
User name                    paul
Full Name                    Paul Garnier
Comment                      Collaborateur
User's comment
Country/region code          000 (System Default)
Account active               Yes
Account expires              Never

Password last set            12/21/2026 8:10:00 AM
Password expires             2/1/2027 8:10:00 AM
Password changeable          12/21/2026 8:10:00 AM
Password required            Yes
User may change password     Yes

Workstations allowed         All
Logon script
User profile
Home directory
Last logon                   Never

Logon hours allowed          All

Local Group Memberships      *Users                *Comptables
Global Group memberships     *None
The command completed successfully.
```

Deux administrateurs : le compte intégré, réservé aux urgences, et votre compte nominatif. Marie et Paul sont de simples utilisateurs, membres du groupe `Comptables`. Le stagiaire n'existe plus.

### À vous de jouer

**1. Le jardinier.** Un lecteur prudent a lu notre encadré et s'est dit : « Si je renomme `Administrator` en `jardinier`, le pirate ne le trouvera jamais. » Vous êtes le pirate, vous avez réussi à lire la liste des comptes. Retrouvez l'administrateur intégré **sans** vous fier aux noms. Faites l'essai pour de vrai, puis rendez son nom au compte.

**2. Le revenant.** Vous créez un groupe `Essais`, vous le supprimez, et vous en recréez un autre, avec exactement le même nom. Avant de taper quoi que ce soit : les deux groupes auront-ils le même SID ? Le second retrouvera-t-il les droits qu'on aurait donnés au premier ? Vérifiez, puis nettoyez.

### Correction

**1. Le jardinier.** Le nom est une étiquette, le numéro ne bouge pas. Et le numéro de l'administrateur intégré finit par `-500` sur toutes les machines du monde. Il suffit donc de filtrer sur la fin du SID, avec `-like` et l'étoile du chapitre 3 :

```powershell
PS C:\> Rename-LocalUser -Name Administrator -NewName jardinier
PS C:\> Get-LocalUser | Where-Object SID -like "*-500" | Select-Object Name,SID
Name      SID
----      ---
jardinier S-1-5-21-3623811015-3361044348-30300820-500
PS C:\> Rename-LocalUser -Name jardinier -NewName Administrator
PS C:\> Get-LocalUser | Format-Table Name,Enabled
Name           Enabled
----           -------
adm-tech          True
Administrator     True
DefaultAccount   False
Guest            False
marie             True
paul              True
```

Le jardinier est démasqué en une ligne. Renommer le compte gêne les robots qui récitent « Administrator » à la chaîne ; cela n'arrête pas quelqu'un qui sait lire un SID. L'erreur classique est de croire le compte **caché**, et de se contenter d'un mot de passe moyen.

Nous avons remis le nom d'origine tout de suite. La suite du livre se connecte avec `Administrator`, et rien n'est plus agaçant qu'un exercice qui change les serrures sans prévenir.

**2. Le revenant.** Même nom, mais pas même groupe :

```powershell
PS C:\> New-LocalGroup -Name Essais | Out-Null
PS C:\> (Get-LocalGroup -Name Essais).SID.Value
S-1-5-21-3623811015-3361044348-30300820-1011
PS C:\> Remove-LocalGroup -Name Essais
PS C:\> New-LocalGroup -Name Essais | Out-Null
PS C:\> (Get-LocalGroup -Name Essais).SID.Value
S-1-5-21-3623811015-3361044348-30300820-1012
PS C:\> Remove-LocalGroup -Name Essais
```

Le dernier nombre a changé. Windows distribue ces numéros dans l'ordre et ne redonne jamais un numéro déjà servi. Un droit accordé au premier groupe `Essais` désigne son SID, et ce SID n'existe plus : le second groupe ne récupère rien. Si vous aviez répondu « oui, puisque c'est le même nom », vous pensiez comme un humain. Windows, lui, ne lit que les numéros.

::: summary
- Un compte **local** n'existe que sur sa machine, dans la base **SAM** ; un compte **de domaine** est enregistré dans Active Directory.
- Pour Windows, un compte **est** son **SID** ; le nom n'est qu'une étiquette. Le **RID**, à la fin du SID, vaut 500 pour l'administrateur intégré et 501 pour l'invité.
- Les groupes intégrés ont des SID universels : `S-1-5-32-544` est `Administrators` sur toutes les machines.
- `Get-LocalUser`, `Get-LocalGroup`, `Get-LocalGroupMember` et `net user` permettent d'inspecter les comptes.
- Avant de supprimer un compte (`Remove-LocalUser`), on le **désactive** (`Disable-LocalUser`) ; une suppression fait disparaître le SID pour toujours.
- On donne les droits à des **groupes** (`New-LocalGroup`, `Add-LocalGroupMember`), pas à des personnes.
- Chaque administrateur a **son propre compte** ; l'`Administrator` intégré devient un compte de secours.
:::
