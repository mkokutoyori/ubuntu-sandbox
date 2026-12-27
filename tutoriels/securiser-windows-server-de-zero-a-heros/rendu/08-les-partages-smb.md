## Les partages SMB

Au chapitre précédent, nous avons posé une serrure sur la porte de `C:\Compta`. Mais ce dossier, personne ne vient le lire en s'asseyant devant le serveur : les comptables y accèdent **depuis leur poste**, à travers le réseau. Pour cela, Windows publie le dossier sous la forme d'un **partage**, et c'est le protocole **SMB** (*Server Message Block*) qui transporte les fichiers d'une machine à l'autre.

Un partage, c'est une deuxième porte, placée **avant** la première. Dans ce chapitre, nous allons apprendre à régler cette porte-là, à voir qui est entré, à mettre quelqu'un dehors, et à fermer les vieilles portes dérobées que SMB traîne derrière lui depuis les années 1990.

### Les partages du serveur

Commençons par l'inventaire. `Get-SmbShare` liste tout ce que le serveur publie :

```powershell
PS C:\> Get-SmbShare
Name   ScopeName Path       Description
----   --------- ----       -----------
ADMIN$ *         C:\Windows Remote Admin
C$     *         C:\        Default share
Compta *         C:\Compta
IPC$   *                    Remote IPC
```

Quatre partages, dont un seul a été créé volontairement : `Compta`. Les trois autres existent sur **tous** les serveurs Windows, et leur nom se termine par un `$` :

| Partage | Ce qu'il publie |
|---------|-----------------|
| `C$` | le disque `C:` **tout entier** |
| `ADMIN$` | le dossier `C:\Windows`, utilisé par les outils d'administration à distance |
| `IPC$` | rien de visible : c'est le guichet par lequel passent les questions d'administration (« quels partages as-tu ? », « qui es-tu ? ») |

Ce `$` final signifie « caché » : l'explorateur d'un poste ne les affiche pas quand on parcourt le serveur. Caché ne veut pas dire protégé, nous y reviendrons.

### Deux portes l'une derrière l'autre

Un partage a sa propre liste de droits, indépendante de celle de NTFS. Regardons celle de `Compta` :

```powershell
PS C:\> Get-SmbShareAccess -Name Compta
Name   ScopeName AccountName AccessControlType AccessRight
----   --------- ----------- ----------------- -----------
Compta *         Everyone    Allow             Full
```

`Everyone`, `Full` : tout le monde a le contrôle total… sur le **partage**. Il ne faut pas s'affoler pour autant. Quand quelqu'un arrive par le réseau, Windows vérifie **les deux** listes, et applique **la plus restrictive**.

Les droits d'un partage sont beaucoup plus simples que ceux de NTFS. Il n'y en a que trois :

| Droit de partage | Équivaut à peu près à |
|------------------|-----------------------|
| `Read` | lire (NTFS `RX`) |
| `Change` | lire, écrire, supprimer (NTFS `M`) |
| `Full` | tout, y compris changer les droits (NTFS `F`) |

Prenons Julien, qui a voulu lire `clients.csv` au chapitre précédent. Le partage lui disait « contrôle total », NTFS lui disait « rien ». Le plus restrictif des deux, c'est « rien » : il a été refusé. Marie, elle, avait « contrôle total » côté partage et « modification » côté NTFS : elle peut modifier.

::: question
Si NTFS suffit à protéger le dossier, pourquoi s'embêter avec les droits du partage ?
:::

Pour deux raisons. La première : la **défense en profondeur**. Le jour où quelqu'un remettra l'héritage sur `C:\Compta` par erreur (cela arrive, en copiant un dossier par exemple), le partage sera la dernière porte encore fermée. La seconde : un refus au niveau du partage arrive **plus tôt**. L'intrus ne voit même pas la liste des fichiers.

### Fermer la porte du partage

Nous allons donc donner au partage la même logique qu'à NTFS : les administrateurs en contrôle total, les comptables en modification, et personne d'autre. On **ajoute d'abord** les bons droits avec `Grant-SmbShareAccess`, puis on **retire** `Everyone` avec `Revoke-SmbShareAccess`. Dans cet ordre, le partage n'est jamais vide, pas même une seconde :

```powershell
PS C:\> Grant-SmbShareAccess -Name Compta -AccountName Administrators -AccessRight Full -Force | Out-Null
PS C:\> Grant-SmbShareAccess -Name Compta -AccountName Comptables -AccessRight Change -Force | Out-Null
PS C:\> Revoke-SmbShareAccess -Name Compta -AccountName Everyone -Force
Name   ScopeName AccountName    AccessControlType AccessRight
----   --------- -----------    ----------------- -----------
Compta *         Administrators Allow             Full
Compta *         Comptables     Allow             Change
```

::: info
Le paramètre `-Force` évite la question de confirmation (« Êtes-vous sûr ? »). Pratique dans un script, mais tapez-le en connaissance de cause : ces commandes s'appliquent immédiatement.
:::

Julien retente sa chance depuis `SRV-SAUVEGARDE` :

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'julien%Des-velos-pour-tous-2024' -c 'get clients.csv /tmp/clients.csv'
tree connect failed: NT_STATUS_ACCESS_DENIED
```

Le message a changé. Au chapitre précédent, c'était l'ouverture du **fichier** qui échouait (`opening remote file`) : Julien entrait dans le partage, et NTFS l'arrêtait devant le fichier. Cette fois, c'est la **connexion au partage** qui est refusée (`tree connect failed`) : il est arrêté à la porte d'entrée. Marie, de son côté, ne voit aucune différence :

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'marie%Trois-cafes-sans-sucre!' -c 'get clients.csv /tmp/clients.csv'
getting file \clients.csv of size 94 as /tmp/clients.csv (940000.0 KiloBytes/sec) (average inf KiloBytes/sec)
```

### Les partages cachés ne sont pas des partages oubliés

Revenons à `C$`. Julien peut-il contourner notre belle porte en passant par le disque entier ? Et l'administrateur ?

```console
root@srv-sauvegarde:~# smbclient '//192.168.20.10/C$' -U 'julien%Des-velos-pour-tous-2024' -c 'ls'
tree connect failed: NT_STATUS_ACCESS_DENIED
root@srv-sauvegarde:~# smbclient '//192.168.20.10/C$' -U 'Administrator%Le-coffre-du-cabinet-est-ferme-2024' -c 'cd Compta; ls'
  .                                   D        0  Mon Dec 21 08:26:21 2026
  ..                                  D        0  Mon Dec 21 08:26:21 2026
  clients.csv                         A       94  Mon Dec 21 08:10:00 2026
  factures-2024.csv                   A       11  Mon Dec 21 08:26:21 2026

		26214400 blocks of size 4096. 26164840 blocks available
```

Julien est refusé : seuls les membres d'`Administrators` ont le droit d'entrer dans `C$`. Mais l'administrateur, lui, se promène dans `C:\Compta` sans avoir jamais touché au partage `Compta`. Les droits que nous venons de régler ne le concernent pas : il est passé par une **autre porte**.

C'est normal, et c'est même utile (sauvegardes, déploiement de logiciels, dépannage). Mais retenez la conséquence : **qui connaît le mot de passe d'un administrateur lit tout le disque à distance**. Tout ce que nous avons fait au chapitre 6 sur les mots de passe des comptes d'administration prend ici tout son sens.

### Qui est connecté ?

Passons sur le poste de Marie, `PC-COMPTA`, et connectons le partage comme un lecteur réseau, la lettre `Z:`. La commande `net use` existe depuis l'époque de MS-DOS, et elle n'a pas pris une ride. Juste après, `Get-SmbConnection` montre, **côté client**, les connexions SMB ouvertes :

```powershell
PS C:\Users\User> net use Z: \\192.168.20.10\Compta /user:marie Trois-cafes-sans-sucre!
The command completed successfully.
PS C:\Users\User> Get-SmbConnection
ServerName    ShareName UserName       Credential Dialect NumOpens
----------    --------- --------       ---------- ------- --------
192.168.20.10 Compta    PC-COMPTA\User marie      3.1.1          1
```

On y lit le serveur, le partage, la session Windows de la personne assise au clavier (`UserName`), le compte utilisé pour se connecter (`Credential`), et le **dialecte**, c'est-à-dire la version de SMB négociée : `3.1.1`, la plus récente. Nous y reviendrons.

Côté serveur, la commande symétrique s'appelle `Get-SmbSession` :

```powershell
PS C:\> Get-SmbSession
SessionId ClientComputerName ClientUserName   NumOpens
--------- ------------------ --------------   --------
        3 192.168.10.10      SRV-ARPEGE\marie        1
       12 192.168.10.20      SRV-ARPEGE\marie        1
```

Une ligne par session : son numéro, l'adresse du poste, le compte, et le nombre de partages ouverts. C'est la commande à taper quand vous vous demandez « qui est en train de travailler sur mon serveur ? », par exemple avant de le redémarrer.

Et justement, il y a une surprise. La session de `PC-COMPTA` (`192.168.10.20`), nous venons de l'ouvrir. Mais qui est ce `marie` connecté depuis `192.168.10.10`, c'est-à-dire depuis `PC-ADMIN` ?

C'est nous ! Au chapitre 2, pour découvrir le laboratoire, nous avions connecté le lecteur `Z:` de `PC-ADMIN` avec le compte de Marie et son **ancien** mot de passe, `Compta2020`. Depuis, au chapitre 6, ce mot de passe a été changé… et la session est toujours là. Une session SMB est authentifiée **une fois**, à l'ouverture : changer le mot de passe du compte ne met pas dehors ceux qui sont déjà entrés.

::: question
Imaginez que ce mot de passe ait été volé. Le voleur s'est connecté, vous changez le mot de passe… et il est toujours là. Comment le mettre dehors ?
:::

### Mettre quelqu'un dehors

`Close-SmbSession` coupe une session net. Visons celle de `PC-ADMIN` :

```powershell
PS C:\> Close-SmbSession -ClientComputerName 192.168.10.10 -Force
PS C:\> Get-SmbSession
SessionId ClientComputerName ClientUserName   NumOpens
--------- ------------------ --------------   --------
       12 192.168.10.20      SRV-ARPEGE\marie        1
```

Il ne reste que la session de `PC-COMPTA`. Que voit-on, de l'autre côté, sur `PC-ADMIN` ?

```powershell
PS C:\Users\User> cmd /c dir Z:\
The user name or password is incorrect.
PS C:\Users\User> net use
New connections will be remembered.

Status       Local     Remote                    Network
-------------------------------------------------------------------------------
Disconnected Z:        \\192.168.20.10\Compta    Microsoft Windows Network
The command completed successfully.
```

Le client SMB de Windows est conçu pour être tenace : quand une connexion tombe, il essaie de la rétablir tout seul, avec le mot de passe qu'il a gardé en mémoire. Ici, ce mot de passe est l'ancien : le serveur le refuse, et le lecteur reste `Disconnected`. Le voleur de tout à l'heure est dehors, pour de bon.

Faisons la même chose avec la session de Marie, sur `PC-COMPTA`, dont le mot de passe est le bon :

```powershell
PS C:\> Close-SmbSession -ClientComputerName 192.168.10.20 -Force
PS C:\> (Get-SmbSession | Measure-Object).Count
0
```

Plus aucune session. Mais retournons sur le poste de Marie, et ouvrons `Z:` :

```powershell
PS C:\Users\User> Get-ChildItem Z:\ | Select-Object Name
Name
----
clients.csv
factures-2024.csv
```

Ça marche ! Et sur le serveur, une **nouvelle** session est apparue, avec un autre numéro :

```powershell
PS C:\> Get-SmbSession
SessionId ClientComputerName ClientUserName   NumOpens
--------- ------------------ --------------   --------
       13 192.168.10.20      SRV-ARPEGE\marie        1
```

Retenez bien la leçon de ces deux essais. Couper une session n'est **pas** une sanction : un client qui connaît le bon mot de passe revient aussitôt, sans même que la personne au clavier s'en aperçoive. `Close-SmbSession` est utile **après** avoir retiré l'accès (mot de passe changé, compte désactivé, droits du partage retirés), pour mettre dehors ceux qui étaient déjà entrés. Les deux gestes vont ensemble.

::: warning
`Close-SmbSession` ferme la session **sans attendre**. Si le client avait des modifications pas encore écrites sur le serveur, elles sont perdues. Prévenez la personne avant, sauf urgence.
:::

### SMB1, la porte dérobée

SMB a plus de trente ans, et il a connu plusieurs versions. La toute première, **SMB1**, est une passoire : pas de chiffrement, une signature facile à contourner, et surtout la faille **EternalBlue**, exploitée en 2017 par le ver **WannaCry**, qui a paralysé des hôpitaux, des usines et des gares dans le monde entier en quelques heures.

Au chapitre 4, nous avons vérifié que SMB1 était désactivé sur notre serveur (`EnableSMB1Protocol : False`). Faisons maintenant le test pour de vrai, en jouant le rôle d'un vieux client qui ne parle **que** SMB1. Sur `SRV-SAUVEGARDE`, l'option `-m` de `smbclient` fixe la version maximale, et `client min protocol` la version minimale :

```console
root@srv-sauvegarde:~# smbclient --option='client min protocol=NT1' -m NT1 -L //192.168.20.10 -U 'marie%Trois-cafes-sans-sucre!'
Protocol negotiation to server 192.168.20.10 (for a protocol between NT1 and NT1) failed: NT_STATUS_CONNECTION_RESET
```

Le serveur a raccroché au nez du client (`CONNECTION_RESET`) dès la première question, avant même de lui demander son nom. C'est exactement ce que l'on veut.

::: info
Vous avez peut-être remarqué, dans les listes de partages de `smbclient -L`, une dernière ligne `SMB1 disabled -- no workgroup available`. Ce n'est pas une erreur : ce message vient du client Linux, qui a lui aussi abandonné SMB1 par défaut, et qui renonce donc à lister le « voisinage réseau » (une fonction qui n'existe qu'en SMB1).
:::

### Signer les échanges

Au chapitre 4, nous avions noté un défaut de plus : `RequireSecuritySignature False`. Les échanges SMB ne sont pas **signés**. Signer un message, c'est y apposer un sceau calculé à partir d'une clé que seuls le client et le serveur connaissent, un peu comme le cachet de cire sur une lettre d'autrefois. Le message reste lisible par qui l'intercepte, mais toute modification brise le sceau, et le destinataire la rejette. Sans signature, un intrus placé entre le poste et le serveur peut **changer** ce qui passe : remplacer un fichier par un autre, ou relayer l'authentification de Marie vers une autre machine pour se faire passer pour elle.

Regardons la connexion de Marie, sur `PC-COMPTA` :

```powershell
PS C:\Users\User> Get-SmbConnection | Format-List ServerName,ShareName,Dialect,Encrypted,Signed
ServerName : 192.168.20.10
ShareName  : Compta
Dialect    : 3.1.1
Encrypted  : False
Signed     : False
```

`Signed : False`. Ni le poste ni le serveur n'exigent la signature : dans ce cas, et dans ce cas seulement, Windows ne signe pas. Il suffit que **l'un des deux** l'exige pour que la connexion soit signée. Exigeons-la côté serveur :

```powershell
PS C:\> Set-SmbServerConfiguration -RequireSecuritySignature $true -Force
PS C:\> Get-SmbServerConfiguration | Format-List EnableSecuritySignature,RequireSecuritySignature
EnableSecuritySignature  : False
RequireSecuritySignature : True
```

Vous voyez deux réglages. `EnableSecuritySignature` (« autoriser la signature ») ne sert qu'avec SMB1 : depuis SMB 2, tout client et tout serveur savent signer, et seul compte le fait de l'**exiger**. C'est `RequireSecuritySignature` qu'il fallait passer à `True`.

Comme pour le mot de passe tout à l'heure, la connexion déjà ouverte garde ses réglages : ils ont été négociés à l'ouverture. Reconnectons le lecteur de Marie :

```powershell
PS C:\Users\User> net use Z: /delete
Z: was deleted successfully.
PS C:\Users\User> net use Z: \\192.168.20.10\Compta /user:marie Trois-cafes-sans-sucre!
The command completed successfully.
PS C:\Users\User> Get-SmbConnection | Format-List ServerName,ShareName,Dialect,Encrypted,Signed
ServerName : 192.168.20.10
ShareName  : Compta
Dialect    : 3.1.1
Encrypted  : False
Signed     : True
```

`Signed : True`. Le défaut n°7 du chapitre 4 est corrigé.

::: info
Côté poste, `New-SmbMapping` accepte aussi `-RequireIntegrity $true` : le poste exige alors la signature pour ce lecteur, même si le serveur ne la demande pas. C'est utile quand on ne maîtrise pas le serveur.
:::

### Chiffrer les échanges

Dernier point, et non des moindres : par défaut, le contenu des fichiers circule **en clair** sur le réseau. Quelqu'un qui écoute le câble entre `PC-COMPTA` et le serveur lit les comptes des clients comme dans un livre. Depuis SMB 3.0, Windows sait chiffrer les échanges, partage par partage :

```powershell
PS C:\> Set-SmbShare -Name Compta -EncryptData $true -Force
PS C:\> Get-SmbShare -Name Compta | Format-List Name,Path,EncryptData
Name        : Compta
Path        : C:\Compta
EncryptData : True
```

Que se passe-t-il pour un client qui ne sait pas chiffrer ? Le serveur le refuse. Testons avec un client limité à SMB 2.1 (`-m SMB2`), puis avec un client normal :

```console
root@srv-sauvegarde:~# smbclient -m SMB2 //192.168.20.10/Compta -U 'marie%Trois-cafes-sans-sucre!' -c 'get clients.csv /tmp/clients.csv'
tree connect failed: NT_STATUS_ACCESS_DENIED
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'marie%Trois-cafes-sans-sucre!' -c 'get clients.csv /tmp/clients.csv'
getting file \clients.csv of size 94 as /tmp/clients.csv (940000.0 KiloBytes/sec) (average inf KiloBytes/sec)
```

Le vieux client est arrêté à la porte du partage, le client récent passe. Sur le poste de Marie, il faut se reconnecter pour que le chiffrement s'applique (une connexion déjà ouverte garde ses réglages) :

```powershell
PS C:\Users\User> net use Z: /delete
Z: was deleted successfully.
PS C:\Users\User> net use Z: \\192.168.20.10\Compta /user:marie Trois-cafes-sans-sucre!
The command completed successfully.
PS C:\Users\User> Get-SmbConnection | Format-List ServerName,ShareName,Dialect,Encrypted,Signed
ServerName : 192.168.20.10
ShareName  : Compta
Dialect    : 3.1.1
Encrypted  : True
Signed     : False
```

`Encrypted : True` : désormais, ce qui passe sur le câble est illisible pour qui l'intercepte.

Et `Signed` est retombé à `False` ? Pas d'inquiétude : un message chiffré est aussi protégé contre la modification, car le chiffrement de SMB 3 scelle chaque message. Windows le sait, et n'affiche alors que `Encrypted : True`. La documentation de Microsoft le dit en toutes lettres : quand une connexion est chiffrée, `Signed` vaut `False`, bien qu'une connexion chiffrée soit aussi signée.

::: question
Et si un vieux logiciel indispensable ne parle que SMB 2 ?
:::

Le réglage `RejectUnencryptedAccess` du serveur décide. Il vaut `True` par défaut : les clients incapables de chiffrer sont refusés. Le passer à `False` (`Set-SmbServerConfiguration -RejectUnencryptedAccess $false`) les laisse entrer… en clair. C'est un compromis, à n'accepter qu'en sachant ce qu'on y perd, et le temps de remplacer le logiciel. On peut aussi chiffrer **tout** le serveur d'un coup avec `Set-SmbServerConfiguration -EncryptData $true`.

### À vous de jouer

**1. Trois refus.** Depuis `SRV-SAUVEGARDE`, trois personnes frappent au partage de la compta, et toutes trois restent dehors :

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'julien%velo' -c 'get clients.csv /tmp/clients.csv'
session setup failed: NT_STATUS_LOGON_FAILURE
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'julien%Des-velos-pour-tous-2024' -c 'get clients.csv /tmp/clients.csv'
tree connect failed: NT_STATUS_ACCESS_DENIED
root@srv-sauvegarde:~# smbclient -m SMB2 //192.168.20.10/Compta -U 'marie%Trois-cafes-sans-sucre!' -c 'get clients.csv /tmp/clients.csv'
tree connect failed: NT_STATUS_ACCESS_DENIED
```

Pour chacune, dites **quelle porte** l'a arrêtée, et qui il faudrait aller voir pour l'aider. Attention, deux messages sont identiques et n'ont pas la même cause.

**2. Prédire avant de taper.** Vous passez `Comptables` de `Change` à `Read` sur le **partage**, sans toucher à NTFS, où ils gardent `M`. Marie pourra-t-elle encore lire `clients.csv` ? Pourra-t-elle déposer un fichier ? Écrivez vos deux réponses, faites l'essai depuis `SRV-SAUVEGARDE` (dans `smbclient`, `put` dépose un fichier comme `get` en rapporte un), puis remettez tout en place.

### Correction

**1. Trois refus.** Le début de chaque message dit à quelle porte on se trouve :

- la première, c'est Julien avec un mauvais mot de passe. `session setup failed` : l'accueil. Le serveur ne sait même pas qui il est, on ne parle pas encore de partage. Il lui faut un bon mot de passe, pas des droits ;
- la deuxième, c'est encore Julien, mot de passe correct. `tree connect failed` : la porte du partage. On sait qui il est, et il n'est pas sur la liste. Tout va bien, c'est voulu ;
- la troisième, c'est **Marie**, dont le nom est bien sur la liste ! Même message pourtant. Relisez la commande : `-m SMB2`. Son client ne sait pas chiffrer, et le partage n'accepte plus que des échanges chiffrés.

L'erreur, pour la troisième, serait d'aller ajouter des droits à Marie. On pourrait lui donner la terre entière, elle resterait dehors. Quand les droits sont bons et que la porte reste fermée, regardez **comment** la personne se présente.

**2. Prédire avant de taper.** Baissons le droit du partage. On retire d'abord l'ancien, puis on pose le nouveau :

```powershell
PS C:\> Revoke-SmbShareAccess -Name Compta -AccountName Comptables -Force | Out-Null
PS C:\> Grant-SmbShareAccess -Name Compta -AccountName Comptables -AccessRight Read -Force
Name   ScopeName AccountName    AccessControlType AccessRight
----   --------- -----------    ----------------- -----------
Compta *         Administrators Allow             Full
Compta *         Comptables     Allow             Read
```

Marie lit le fichier, puis essaie d'en déposer un :

```console
root@srv-sauvegarde:~# echo "essai" > /tmp/essai.txt
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'marie%Trois-cafes-sans-sucre!' -c 'get clients.csv /tmp/clients.csv'
getting file \clients.csv of size 94 as /tmp/clients.csv (940000.0 KiloBytes/sec) (average inf KiloBytes/sec)
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'marie%Trois-cafes-sans-sucre!' -c 'put /tmp/essai.txt essai.txt'
NT_STATUS_ACCESS_DENIED opening remote file \essai.txt
```

La lecture passe, le dépôt est refusé. NTFS lui accordait `M`, le partage ne lui accorde que `Read`, et Windows retient le plus restrictif. Si vous avez répondu « elle peut écrire, puisque NTFS le dit », vous avez oublié la première des deux portes.

On remet `Change`, sinon Marie nous appellera dans l'heure, et le TP de cette partie ne marcherait plus :

```powershell
PS C:\> Revoke-SmbShareAccess -Name Compta -AccountName Comptables -Force | Out-Null
PS C:\> Grant-SmbShareAccess -Name Compta -AccountName Comptables -AccessRight Change -Force
Name   ScopeName AccountName    AccessControlType AccessRight
----   --------- -----------    ----------------- -----------
Compta *         Administrators Allow             Full
Compta *         Comptables     Allow             Change
```

::: summary
- Un dossier publié sur le réseau a **deux** listes de droits : celle du **partage** et celle de **NTFS**. Windows applique la plus restrictive.
- `Get-SmbShare` liste les partages ; `Get-SmbShareAccess`, `Grant-SmbShareAccess` et `Revoke-SmbShareAccess` lisent et règlent leurs droits (`Read`, `Change`, `Full`). On ajoute d'abord, on retire ensuite.
- `C$`, `ADMIN$` et `IPC$` existent sur tous les serveurs ; le `$` les **cache** sans les protéger. Un administrateur y lit tout le disque.
- `Get-SmbConnection` (côté client) et `Get-SmbSession` (côté serveur) montrent les connexions. Changer un mot de passe ne ferme pas les sessions déjà ouvertes ; `Close-SmbSession` les coupe, et seul un client qui a encore le bon mot de passe revient.
- **SMB1** doit rester désactivé : c'est la porte d'entrée de WannaCry.
- Une connexion SMB est **signée** dès que le client ou le serveur l'exige : `Set-SmbServerConfiguration -RequireSecuritySignature $true` l'impose à tous les clients, et `Get-SmbConnection` le confirme (`Signed`) après reconnexion.
- `Set-SmbShare -EncryptData $true` chiffre un partage ; les clients sans SMB 3 sont refusés tant que `RejectUnencryptedAccess` vaut `True`.
:::
