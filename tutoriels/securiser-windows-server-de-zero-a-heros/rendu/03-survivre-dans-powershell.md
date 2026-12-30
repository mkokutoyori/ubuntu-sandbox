## Survivre dans PowerShell

Un serveur Windows se manipule très bien à la souris. Mais un administrateur sérieux passe l'essentiel de son temps dans une fenêtre noire, pour trois raisons : **c'est plus rapide**, **c'est reproductible** (une commande se copie, se rejoue, s'envoie à cent serveurs), et **c'est souvent la seule interface** (un serveur installé en mode « Core » n'a même pas de bureau). Dans ce cours, tout se fait en ligne de commande. Pas de panique : ce chapitre vous apprend tout ce qu'il faut pour ne pas vous perdre.

Toutes les commandes de ce chapitre se tapent sur `SRV-ARPEGE`, connecté en `Administrator`.

### cmd, PowerShell : de quoi parle-t-on ?

Windows possède deux « fenêtres de commandes » :

- **`cmd`**, l'invite de commandes, héritée du vieux MS-DOS. Ses commandes sont courtes et cryptiques (`dir`, `net user`, `ipconfig`) et ne savent échanger que du **texte**.
- **PowerShell**, bien plus moderne. Ses commandes, qu'on appelle des **cmdlets** (prononcez « commande-lette »), manipulent des **objets** : pas des lignes de texte, mais des choses structurées, avec des propriétés (un compte d'utilisateur a un nom, une description, un état activé ou non…).

Les deux cohabitent, et PowerShell sait aussi lancer les vieilles commandes de `cmd`. Dans ce cours, nous utiliserons PowerShell, et nous reviendrons sur les outils `cmd` quand ils sont incontournables (`net`, `icacls`, `auditpol`…).

### Les premiers pas : où suis-je, qu'y a-t-il ici ?

Au démarrage, PowerShell affiche une **invite** (le *prompt*) qui indique l'endroit où l'on se trouve : `PS C:\Users\Administrator>`. Pour le demander explicitement :

```powershell
PS C:\Users\Administrator> Get-Location
Path
----
C:\Users\Administrator
```

Nous sommes dans le dossier personnel du compte `Administrator`. Pour changer de dossier, on utilise `Set-Location` (en abrégé `cd`), et pour lister son contenu `Get-ChildItem` (en abrégé `dir` ou `ls`) :

```powershell
PS C:\Users\Administrator> Set-Location C:\
PS C:\> Get-ChildItem
    Directory: C:\

Mode                 LastWriteTime         Length Name
----                 -------------         ------ ----
d----          12/21/2026  8:10 AM                Compta
d----          12/21/2026  8:10 AM                Program Files
d----          12/21/2026  8:10 AM                Program Files (x86)
d----          12/21/2026  8:10 AM                ProgramData
d----          12/21/2026  8:10 AM                Users
d----          12/21/2026  8:10 AM                Windows
```

On reconnaît nos dossiers : `Compta` (celui du cabinet), `Windows` (le système), `Program Files` (les logiciels), `Users` (les comptes). Le `d` de la colonne `Mode` signifie *directory*, un dossier ; un `a` indiquerait un fichier prêt à être archivé.

Pour lire un fichier texte, `Get-Content` (abrégé `cat` ou `type`) :

```powershell
PS C:\> Get-Content C:\Compta\clients.csv
id;client;solde
1;Boulangerie Dupain;1250.40
2;Garage Moteur;8790.00
3;Cabinet Lumiere;430.15
```

Voilà le fameux fichier des clients, que nous avons vu partir chez le pirate. Remarquez la logique des noms : chaque cmdlet s'appelle **Verbe-Nom**, avec un verbe qui dit ce qu'on fait (`Get` : obtenir, `Set` : régler, `New` : créer, `Remove` : supprimer…) et un nom qui dit sur quoi. C'est la grande force de PowerShell : une fois qu'on a compris le principe, on **devine** les commandes.

::: info
Les **alias** sont des raccourcis. `dir`, `ls` et `gci` désignent tous `Get-ChildItem` ; `cd` désigne `Set-Location` ; `cat` et `type` désignent `Get-Content`. Dans les scripts, on écrit toujours le nom complet pour rester lisible ; en ligne de commande, les alias font gagner du temps.
:::

### Trouver la commande dont on a besoin

Vous ne connaissez pas toutes les cmdlets, personne ne les connaît. Il suffit de savoir les **chercher**. `Get-Command` liste les commandes disponibles, filtrées par verbe ou par nom. Quelles sont toutes les commandes qui parlent de comptes utilisateurs locaux ?

```powershell
PS C:\> Get-Command -Noun LocalUser | Select-Object Name
Name
----
Disable-LocalUser
Enable-LocalUser
Get-LocalUser
New-LocalUser
Remove-LocalUser
Rename-LocalUser
Set-LocalUser
```

Toute la famille apparaît : lire, créer, supprimer, désactiver, activer, renommer et modifier. Le nom est le même, seul le verbe change. Pour comprendre une commande en particulier, `Get-Help` affiche son mode d'emploi :

```powershell
PS C:\> Get-Help Get-LocalUser
NAME
    Get-LocalUser

SYNOPSIS
    Gets local user accounts.

SYNTAX
    Get-LocalUser [[-Name] <String[]>] [<CommonParameters>]

    Get-LocalUser [[-SID] <SecurityIdentifier[]>] [<CommonParameters>]

DESCRIPTION
    The Get-LocalUser cmdlet gets local user accounts.

RELATED LINKS
    Get-Help Get-LocalUser -Online

REMARKS
    To see the examples, type: "Get-Help Get-LocalUser -Examples"
    For more information, type: "Get-Help Get-LocalUser -Detailed"
    For technical information, type: "Get-Help Get-LocalUser -Full"
```

Vous y voyez le **synopsis** (à quoi ça sert), la **syntaxe** (les paramètres acceptés : ceux entre crochets sont facultatifs) et la description. Avec `Get-Help <commande> -Examples`, on obtient des exemples prêts à copier.

::: remember
Quand vous ne savez pas comment faire : `Get-Command` pour trouver, `Get-Help` pour comprendre. Ces deux commandes valent mieux que n'importe quel aide-mémoire.
:::

### Le pipeline : brancher les commandes les unes sur les autres

C'est ici que PowerShell devient puissant. Le caractère `|` (le **tube**, ou *pipe*, obtenu avec `Alt Gr` + `6` sur un clavier français) envoie le résultat d'une commande à la suivante, comme un tuyau. Et ce qui circule dans le tuyau, ce ne sont pas des lignes de texte, ce sont des **objets**.

Prenons le cas qui nous intéresse : quels sont les comptes **actifs** de ce serveur ? On liste les comptes avec `Get-LocalUser`, puis on **filtre** avec `Where-Object` (ne garder que ceux dont la propriété `Enabled` est vraie) et on **choisit les colonnes** avec `Select-Object` :

```powershell
PS C:\> Get-LocalUser | Where-Object Enabled | Select-Object Name
Name
----
Administrator
marie
paul
stagiaire
```

`Guest` n'apparaît pas : c'est un compte invité, désactivé par défaut. Trois autres cmdlets de pipeline reviennent tout le temps :

- `Sort-Object` : trier, selon une propriété ;
- `Format-Table` (et `Format-List`) : choisir la **présentation** ;
- `Measure-Object` : compter.

```powershell
PS C:\> Get-LocalUser | Sort-Object Name | Format-Table Name,Enabled
Name           Enabled
----           -------
Administrator     True
DefaultAccount   False
Guest            False
marie             True
paul              True
stagiaire         True
```

Un **service** est un programme que Windows fait travailler en coulisses, sans fenêtre ; nous leur consacrerons le chapitre 20. Combien tournent en ce moment ?

```powershell
PS C:\> Get-Service | Where-Object Status -eq Running | Measure-Object
Count    : 47
Sum      :
Average  :
Minimum  :
Maximum  :
Property :
```

::: warning
Les cmdlets `Format-*` doivent toujours se placer **en dernier** dans un pipeline. Elles transforment les objets en texte de mise en forme, et on ne peut plus rien faire de propre après elles.
:::

### Les variables

Un nom précédé du symbole `$` désigne une **variable**, une boîte où l'on range un résultat pour le réutiliser :

```powershell
PS C:\> $comptes = Get-LocalUser
PS C:\> $comptes.Count
6
PS C:\> $comptes | ForEach-Object { $_.Name.ToUpper() }
ADMINISTRATOR
DEFAULTACCOUNT
GUEST
MARIE
PAUL
STAGIAIRE
```

Nous avons rangé les six comptes dans `$comptes`, demandé combien il y en avait (`.Count`), puis, avec `ForEach-Object`, appliqué une action à chacun (ici, passer son nom en majuscules). Dans le bloc `{ ... }`, la variable spéciale `$_` désigne « l'élément courant ».

### Regarder dans un objet

Un objet possède beaucoup plus de propriétés que les deux ou trois que la table nous montre. Pour tout voir, on utilise `Format-List` :

```powershell
PS C:\> Get-LocalUser -Name marie | Format-List Name,FullName,Description,Enabled,PasswordRequired
Name             : marie
FullName         : Marie Lefort
Description      : Comptable
Enabled          : True
PasswordRequired : True
```

On comprend mieux pourquoi « objet » : le compte de Marie a un nom, un nom complet, une description, un état… et d'autres propriétés encore (son SID, la date de son mot de passe), que nous exploiterons aux chapitres 5 et 6.

### Garder une trace : exporter

Un administrateur doit souvent **fournir un rapport** : la liste des comptes à un auditeur, par exemple. PowerShell sait exporter n'importe quel résultat au format CSV (un tableau écrit en texte, que lira Excel) avec `Export-Csv`, ou au format JSON (un autre texte, fait pour être relu par des programmes) avec `ConvertTo-Json` :

```powershell
PS C:\> Get-LocalUser | Select-Object Name,Enabled | Export-Csv C:\comptes.csv -NoTypeInformation
PS C:\> Get-Content C:\comptes.csv
"Name","Enabled"
"Administrator","True"
"DefaultAccount","False"
"Guest","False"
"marie","True"
"paul","True"
"stagiaire","True"
```

Et pour chercher une ligne précise dans un fichier, comme `grep` sous Linux, il y a `Select-String` :

```powershell
PS C:\> Get-Content C:\Compta\clients.csv | Select-String Garage
2;Garage Moteur;8790.00
```

### Les vieux outils sont toujours là

PowerShell comprend aussi les commandes de `cmd` : `ver` (la version de Windows), `whoami` (qui suis-je ?), `net user` (les comptes). Nous les croiserons souvent :

```powershell
PS C:\> ver
Microsoft Windows [Version 10.0.20348.587]
PS C:\> whoami
SRV-ARPEGE\Administrator
PS C:\> net user
User accounts for \\SRV-ARPEGE

-------------------------------------------------------------------------------
Administrator            DefaultAccount           Guest
marie                    paul                     stagiaire
The command completed successfully.
```

Remarquez `whoami` : il répond `SRV-ARPEGE\Administrator`. Un compte Windows s'écrit toujours **`DOMAINE\compte`** ; pour un compte local, le « domaine » est le **nom de la machine**.

### Quand ça ne marche pas

Une commande échoue ? Lisez le message : il dit presque toujours ce qui ne va pas.

```powershell
PS C:\> Stop-Process -Name inexistant
Stop-Process: Cannot find a process with the name "inexistant". Verify the process name and call the cmdlet again.
```

Un **processus** est un programme en train de tourner ; ici, aucun ne porte ce nom. Les messages de PowerShell sont longs mais précis : le nom de la cmdlet en tête, puis la cause.

::: info
Quelques raccourcis qui sauvent la vie : la touche **Tab** complète les noms de commandes, de paramètres et de chemins ; les flèches **haut** et **bas** parcourent l'historique ; `cls` efface l'écran ; `Ctrl` + `C` interrompt la commande en cours.
:::

### À vous de jouer

Trois exercices, à faire sur `SRV-ARPEGE`. Vous avez déjà tout ce qu'il faut dans ce chapitre.

**1. Les faux endormis.** Le patron veut la liste des comptes **désactivés**. Un ami vous souffle cette commande, et vous donne le résultat avec :

```powershell
PS C:\> Get-LocalUser | Where-Object Enabled -eq "False" | Select-Object Name
Name
----
Administrator
marie
paul
stagiaire
```

Marie, désactivée ? Elle est assise en face de vous. Qu'est-ce qui cloche, et que fallait-il écrire ?

**2. Le rapport venu de l'espace.** Le même ami, décidément en forme, a voulu exporter la liste des comptes dans `C:\rapport.csv`. Il a déjà vu dans ce chapitre comment choisir ses colonnes :

```powershell
PS C:\> Get-LocalUser | Format-Table Name,Enabled | Export-Csv C:\rapport.csv
PS C:\> Get-Content C:\rapport.csv
"ClassId2e4f51ef21dd47e99d3c952918aff9cd","pageHeaderEntry","pageFooterEntry","autosizeInfo","shapeInfo","groupingEntry"
"033ecb2bc07a4d43b5ef94ed5a35d280",,,,"Microsoft.PowerShell.Commands.Internal.Format.TableHeaderInfo",
"9e210fe47d09416682b841769c78b8a3",,,,,
"27c87ef9bbda4f709f6b4002fa4af63c",,,,,
"27c87ef9bbda4f709f6b4002fa4af63c",,,,,
"27c87ef9bbda4f709f6b4002fa4af63c",,,,,
"27c87ef9bbda4f709f6b4002fa4af63c",,,,,
"27c87ef9bbda4f709f6b4002fa4af63c",,,,,
"27c87ef9bbda4f709f6b4002fa4af63c",,,,,
"4ec4f0187cb04f4cb6973460dfe252df",,,,,
"cf522b78d86c486691226b40aa69e95c",,,,,
```

Expliquez-lui ce qui s'est passé, puis refaites le rapport proprement. Quand vous l'aurez relu, supprimez le fichier. Aucune page ne vous a montré la commande qui supprime, mais vous devriez pouvoir la deviner.

**3. La pêche aux commandes.** Dans le prochain chapitre, il faudra dire **qui fait partie d'un groupe** de comptes locaux. Vous connaissez la famille `LocalUser`. Trouvez seul la famille des groupes, puis la commande qui répond à la question, et enfin son mode d'emploi.

### Correction

**1. Les faux endormis.** La commande a rendu exactement le contraire de ce qu'on lui demandait. La colonne `Enabled` ne contient pas un mot, elle contient un **oui ou non**. Pour PowerShell, ces deux valeurs s'écrivent `$true` et `$false`, avec le dollar.

Entre guillemets, `"False"` est un simple texte. Or, quand PowerShell doit comparer un oui/non à un texte, il transforme le texte en oui/non, avec une règle très bête : un texte vide veut dire non, **tout autre texte veut dire oui**. Même s'il est écrit « non » dessus ! La commande cherchait donc les comptes actifs. Voici la bonne :

```powershell
PS C:\> Get-LocalUser | Where-Object Enabled -eq $false | Select-Object Name
Name
----
DefaultAccount
Guest
```

`Guest` et `DefaultAccount`, les deux que Windows endort dès l'installation. Le plus vicieux, c'est qu'aucun message d'erreur ne vous aurait alerté. Quand un résultat vous étonne, méfiez-vous de la commande avant de vous méfier de Marie.

**2. Le rapport venu de l'espace.** C'est notre avertissement de tout à l'heure, en vrai : les cmdlets `Format-*` se placent **en dernier**. `Format-Table` ne transmet pas des comptes à la suite du pipeline, il transmet des consignes de dessin : début de tableau, une ligne, une ligne, fin de tableau. `Export-Csv` a scrupuleusement exporté les consignes. Comptez : six lignes identiques au milieu, une par compte. Les noms, eux, sont perdus.

Pour **choisir des colonnes** au milieu d'un pipeline, on prend `Select-Object`. Et pour supprimer un fichier, le verbe est `Remove` :

```powershell
PS C:\> Get-LocalUser | Select-Object Name,Enabled | Export-Csv C:\rapport.csv
PS C:\> Get-Content C:\rapport.csv
"Name","Enabled"
"Administrator","True"
"DefaultAccount","False"
"Guest","False"
"marie","True"
"paul","True"
"stagiaire","True"
PS C:\> Remove-Item C:\rapport.csv
```

Si vous avez cherché du côté de `Delete-File`, c'était bien raisonné, mais PowerShell n'emploie que des verbes d'une liste officielle, et *Delete* n'y est pas. Nous effaçons le fichier parce qu'une liste de comptes oubliée à la racine d'un disque est un cadeau pour un visiteur curieux. Prenez l'habitude tout de suite.

**3. La pêche aux commandes.** On sait que le nom ressemble à `LocalGroup`. L'étoile `*` veut dire « n'importe quelle suite de lettres » : elle ramène toute la famille, y compris les noms un peu plus longs.

```powershell
PS C:\> Get-Command -Noun LocalGroup* | Select-Object Name
Name
----
Add-LocalGroupMember
Get-LocalGroup
Get-LocalGroupMember
New-LocalGroup
Remove-LocalGroup
Remove-LocalGroupMember
Rename-LocalGroup
Set-LocalGroup
PS C:\> Get-Help Get-LocalGroupMember
NAME
    Get-LocalGroupMember

SYNOPSIS
    Gets members from a local group.

SYNTAX
    Get-LocalGroupMember [[-Member] <String>] [-Name] <String> [<CommonParameters>]

    Get-LocalGroupMember [-Group] <LocalGroup> [[-Member] <String>] [<CommonParameters>]

    Get-LocalGroupMember [[-Member] <String>] [-SID] <SecurityIdentifier> [<CommonParameters>]

DESCRIPTION
    The Get-LocalGroupMember cmdlet gets members from a local group.

RELATED LINKS
    Get-Help Get-LocalGroupMember -Online

REMARKS
    To see the examples, type: "Get-Help Get-LocalGroupMember -Examples"
    For more information, type: "Get-Help Get-LocalGroupMember -Detailed"
    For technical information, type: "Get-Help Get-LocalGroupMember -Full"
```

On veut *obtenir* (`Get`) les *membres* (`Member`) d'un groupe : c'est `Get-LocalGroupMember`. Son mode d'emploi montre trois façons de désigner le groupe, mais une seule idée : il lui faut un groupe, et tout le reste est entre crochets, donc facultatif. Sans l'étoile, vous auriez manqué précisément la commande utile : `-Noun LocalGroup` ne ramène que les noms exactement égaux à `LocalGroup`.

Vous venez de faire ce que font les administrateurs toute la journée. Ils ne savent pas toutes les commandes par cœur, ils savent les trouver.

::: summary
- **PowerShell** manipule des **objets** et pas du texte ; ses commandes (les **cmdlets**) s'appellent toutes **Verbe-Nom**.
- `Get-Command` cherche une commande, `Get-Help` explique son usage.
- `Get-ChildItem`, `Set-Location`, `Get-Content` (alias `dir`, `cd`, `cat`) servent à naviguer et à lire.
- Le **pipeline** `|` branche les commandes : `Where-Object` filtre, `Select-Object` choisit des colonnes, `Sort-Object` trie, `Measure-Object` compte, `Format-Table` et `Format-List` mettent en forme (toujours en dernier).
- Une **variable** commence par `$`, et `$_` désigne l'élément courant dans `ForEach-Object`.
- `Export-Csv` et `ConvertTo-Json` produisent des rapports ; `Select-String` cherche dans un texte.
- Les outils de `cmd` (`net`, `whoami`, `ver`…) fonctionnent toujours dans PowerShell.
- Un compte Windows s'écrit `DOMAINE\compte`, le domaine d'un compte local étant le nom de la machine.
:::
