## Les ports ouverts

Nous avons verrouillé trois entrées : le Bureau à distance, SSH et WinRM. Mais ce sont celles que nous **connaissions**. Un serveur en a d'autres, qui étaient ouvertes avant notre arrivée et que personne n'a demandées. Au chapitre 4, nous les avions seulement comptées. Cette fois, nous allons poser à chacune les trois questions du videur : qui es-tu, qui viens-tu voir, et qui t'a invité ?

Dans ce chapitre, vous apprendrez à dresser la liste des ports ouverts, à retrouver le programme caché derrière chacun, puis à **fermer** ceux qui ne servent à personne.

### Un port ouvert, c'est un programme qui attend

Un « port ouvert » n'est pas un trou dans la machine. C'est un programme qui a dit à Windows : « si quelqu'un appelle ce numéro, passe-le-moi ». On dit qu'il **écoute**. Pas de programme, pas de port ouvert : si quelqu'un appelle, Windows répond qu'il n'y a personne.

La conséquence est importante. Chaque port ouvert fait travailler du code sur des données envoyées par un inconnu. Si ce code a une faille, l'inconnu peut l'exploiter, parfois sans le moindre mot de passe. L'ensemble de ces points d'entrée s'appelle la **surface d'attaque** du serveur, et la meilleure façon de protéger un programme inutile, c'est encore de l'arrêter.

### Vu de l'intérieur

La commande la plus connue est la vieille `netstat`. L'option `-a` montre tout, `-n` affiche des numéros plutôt que des noms, et `-o` ajoute le numéro du processus propriétaire :

```powershell
PS C:\Users\Administrator> netstat -ano
Active Connections

  Proto  Local Address          Foreign Address        State           PID
  TCP    0.0.0.0:22             0.0.0.0:0              LISTENING       5292
  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       784
  TCP    0.0.0.0:445            0.0.0.0:0              LISTENING       4
  TCP    0.0.0.0:3389           0.0.0.0:0              LISTENING       1096
  TCP    0.0.0.0:5986           0.0.0.0:0              LISTENING       4
  TCP    0.0.0.0:49664          0.0.0.0:0              LISTENING       636
  TCP    0.0.0.0:49665          0.0.0.0:0              LISTENING       548
  TCP    0.0.0.0:49666          0.0.0.0:0              LISTENING       912
  TCP    0.0.0.0:49667          0.0.0.0:0              LISTENING       964
  TCP    0.0.0.0:49668          0.0.0.0:0              LISTENING       1800
  TCP    0.0.0.0:49669          0.0.0.0:0              LISTENING       620
  TCP    192.168.20.10:139      0.0.0.0:0              LISTENING       4
  TCP    192.168.20.10:3389     192.168.10.10:49157    TIME_WAIT       1096
  TCP    [::]:22                [::]:0                 LISTENING       5292
  TCP    [::]:135               [::]:0                 LISTENING       784
  TCP    [::]:445               [::]:0                 LISTENING       4
  TCP    [::]:3389              [::]:0                 LISTENING       1096
  TCP    [::]:5986              [::]:0                 LISTENING       4
  TCP    [::]:49664             [::]:0                 LISTENING       636
  TCP    [::]:49665             [::]:0                 LISTENING       548
  TCP    [::]:49666             [::]:0                 LISTENING       912
  TCP    [::]:49667             [::]:0                 LISTENING       964
  TCP    [::]:49668             [::]:0                 LISTENING       1800
  TCP    [::]:49669             [::]:0                 LISTENING       620
  UDP    0.0.0.0:123            *:*                                    912
  UDP    0.0.0.0:5353           *:*                                    836
  UDP    0.0.0.0:5355           *:*                                    836
  UDP    192.168.20.10:137      *:*                                    4
  UDP    192.168.20.10:138      *:*                                    4
  UDP    [::]:123               *:*                                    912
  UDP    [::]:5353              *:*                                    836
  UDP    [::]:5355              *:*                                    836
```

Lisons-la colonne par colonne.

- **`Proto`** : TCP ou UDP. TCP établit une connexion, comme un appel téléphonique ; UDP envoie un message, comme une carte postale. En UDP, il n'y a donc pas d'état `LISTENING` : la boîte aux lettres existe, c'est tout.
- **`Local Address`** : l'adresse et le port sur lesquels le programme attend. `0.0.0.0` veut dire « toutes mes adresses IPv4 », `[::]` « toutes mes adresses IPv6 ». Un programme qui écouterait sur `127.0.0.1` ne serait joignable que depuis le serveur lui-même.
- **`State`** : `LISTENING` veut dire « j'attends ». Une ligne `TIME_WAIT` est une conversation terminée, que Windows garde encore quelques minutes dans ses papiers avant de la jeter.
- **`PID`** : le numéro du processus.

::: info
Presque tous les ports apparaissent deux fois, en IPv4 et en IPv6. C'est normal, et c'est à retenir : fermer une porte en IPv4 en la laissant ouverte en IPv6 est un oubli courant.
:::

Un numéro de processus ne dit pas grand-chose à un humain. PowerShell peut faire la correspondance pour nous. `Get-NetTCPConnection` donne les ports TCP, et nous fabriquons une colonne `Programme` qui va chercher le nom du processus :

```powershell
PS C:\Users\Administrator> Get-NetTCPConnection -State Listen | Sort-Object LocalPort,LocalAddress | Format-Table LocalPort,LocalAddress,@{n='Programme';e={(Get-Process -Id $_.OwningProcess).ProcessName}}
LocalPort LocalAddress  Programme
--------- ------------  ---------
       22 ::            sshd
       22 0.0.0.0       sshd
      135 ::            svchost
      135 0.0.0.0       svchost
      139 192.168.20.10 System
      445 ::            System
      445 0.0.0.0       System
     3389 ::            svchost
     3389 0.0.0.0       svchost
     5986 ::            System
     5986 0.0.0.0       System
    49664 ::            lsass
    49664 0.0.0.0       lsass
    49665 ::            wininit
    49665 0.0.0.0       wininit
    49666 ::            svchost
    49666 0.0.0.0       svchost
    49667 ::            svchost
    49667 0.0.0.0       svchost
    49668 ::            spoolsv
    49668 0.0.0.0       spoolsv
    49669 ::            services
    49669 0.0.0.0       services
```

`sshd` se reconnaît tout de suite. `System`, c'est le noyau de Windows lui-même : il tient le partage de fichiers et WinRM. Mais `svchost` ?

`svchost` (*service host*, « hôte de services ») est une boîte dans laquelle Windows range ses services. Il en existe plusieurs exemplaires, et le nom du processus ne dit pas ce qu'il y a dedans. C'est `tasklist /svc` qui ouvre la boîte. Regardons celle qui écoute sur le port UDP 5355 :

```powershell
PS C:\Users\Administrator> $svchost = (Get-NetUDPEndpoint -LocalPort 5355)[0].OwningProcess
PS C:\Users\Administrator> tasklist /svc /fi "PID eq $svchost"
Image Name                     PID Services
========================= ======== ============================================
svchost.exe                    836 Dnscache, NetBT, LanmanWorkstation
```

Le **DNS** est l'annuaire du réseau : on lui donne un nom de machine, il rend une adresse. `Dnscache` est le client DNS de Windows, c'est-à-dire celui qui pose les questions. Voilà notre premier suspect : pourquoi un **client** attendrait-il des visites ?

### Vu de l'extérieur

L'intérieur ne raconte que la moitié de l'histoire. Entre un port qui écoute et un visiteur, il y a le pare-feu. Demandons au pirate ce qu'il voit, en balayant tous les ports TCP avec `-p-` :

```console
user@pc-pirate:~$ nmap -Pn -p- 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 09:59 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000081s latency).
Not shown: 65526 filtered tcp ports (no-response)
PORT      STATE SERVICE
135/tcp   open  msrpc
139/tcp   open  netbios-ssn
445/tcp   open  microsoft-ds
49664/tcp open  unknown
49665/tcp open  unknown
49666/tcp open  unknown
49667/tcp open  unknown
49668/tcp open  unknown
49669/tcp open  unknown

Nmap done: 1 IP address (1 host up) scanned in 128.90 seconds
```

Sur 65 535 portes, 65 526 se taisent. Parmi elles, il y a celles que nous avons fermées aux inconnus dans les trois derniers chapitres (22, 3389, 5985 et 5986), et toutes celles où aucun programme n'écoute : grâce au mode furtif du chapitre 12, le pirate ne peut pas les distinguer. Mais neuf portes sont grandes ouvertes : **135**, **139**, **445**, et six numéros à cinq chiffres que nous n'avons jamais demandés, de **49664** à **49669**.

::: question
Faut-il regarder de l'intérieur ou de l'extérieur ?
:::

Les deux, toujours. De l'intérieur, vous voyez **tout** ce qui écoute, y compris ce que le pare-feu cache aujourd'hui et qu'une erreur de règle découvrira demain. De l'extérieur, vous voyez ce qui est **vraiment** atteignable, règles comprises. Un pare-feu mal réglé ne se voit pas de l'intérieur ; un programme inutile bien filtré ne se voit pas de l'extérieur.

### Qui a besoin de quoi ?

C'est maintenant que le métier commence. Pour chaque port, une seule question compte : **qui, au cabinet, en a besoin ?**

| Port | Service | Qui en a besoin | Décision |
|------|---------|-----------------|----------|
| 22 TCP | SSH | les bureaux | garder, limiter |
| 135 TCP | RPC, le standard des services de Windows | Windows lui-même, en local | garder, fermer au pare-feu |
| 49664 à 49669 TCP | RPC : six services internes de Windows, les postes intérieurs du standard | Windows lui-même, en local | garder, fermer au pare-feu |
| 139 TCP, 137 et 138 UDP | partage de fichiers par NetBIOS, et l'annonce des noms qui va avec | **personne** | **fermer** |
| 445 TCP | partage de fichiers SMB | les bureaux, la sauvegarde | garder, limiter |
| 3389 TCP | Bureau à distance | les bureaux | garder, limiter |
| 5986 TCP | WinRM en HTTPS | `PC-ADMIN` | garder, limiter |
| 123 UDP | heure | le serveur lui-même | garder |
| 5353 UDP | mDNS | **personne** | **fermer** |
| 5355 UDP | LLMNR | **personne** | **fermer** |

Le 135 et les six numéros étranges forment une famille. **RPC** (*Remote Procedure Call*, « appel de procédure à distance ») permet à un programme de demander à un autre, sur la même machine ou ailleurs, de faire un travail pour lui : « arrête ce service », « donne-moi la liste des tâches ».

Des dizaines de services de Windows répondent ainsi. Plutôt que de réserver un numéro célèbre à chacun, Windows leur donne au démarrage un port libre, pris entre 49152 et 65535. Mais comment les appeler, si l'on ne connaît pas leur numéro ? On passe par le **standard**, comme dans une grande entreprise. Le port **135** est la standardiste : on lui demande un service, elle répond « poste 49667 », et l'on rappelle ce numéro.

Voilà pourquoi votre liste contient ces ports : `lsass` (qui vérifie les mots de passe), `wininit` (le démarrage de Windows), les journaux et le planificateur de tâches (chacun dans son `svchost`), `spoolsv`, le spouleur d'impression (qui fait patienter les documents devant l'imprimante) et `services` (le chef des services eux-mêmes). Sur un autre serveur, ou après un redémarrage, les numéros peuvent être distribués autrement : c'est le programme qui compte, pas le numéro.

On ne ferme pas ces programmes : Windows ne vivrait pas sans eux. On empêche les visiteurs d'y arriver, et ce sera le travail du pare-feu, au chapitre 16. Un seul fait exception, le spouleur : nous le retrouverons au chapitre 20. Les trois lignes « personne », en revanche, sont pour nous.

::: warning
« Je ne sais pas à quoi ça sert » n'est pas une raison de fermer. C'est une raison de **chercher**. Fermez un port dont vous ignorez le rôle, et vous découvrirez à quoi il servait au pire moment, un lundi à neuf heures.
:::

### Fermer le 139 : adieu NetBIOS

Dans les années 1980, les PC se parlaient par **NetBIOS**, un système où chaque machine criait son nom sur le réseau. Le partage de fichiers passait alors par le port 139, les noms et les annonces par les ports UDP 137 et 138. Depuis Windows 2000, il passe directement par le 445, et NetBIOS n'est gardé que par politesse envers des machines qui n'existent plus. `nbtstat -n` montre ce que notre serveur continue pourtant à crier :

```powershell
PS C:\Users\Administrator> nbtstat -n | Select-String "SRV-ARPEGE|WORKGROUP"
    SRV-ARPEGE     <00>  UNIQUE      Registered
    WORKGROUP      <00>  GROUP       Registered
    SRV-ARPEGE     <20>  UNIQUE      Registered
```

Le nom de la machine, celui du groupe de travail, et `<20>`, qui signifie « je partage des fichiers ». C'est un cadeau pour qui fait du repérage.

NetBIOS se coupe **par carte réseau**. Il n'y a pas de commande dédiée ; on passe par **CIM**, le grand catalogue où Windows décrit chacun de ses composants sous forme d'objets. `Get-CimInstance` demande les cartes qui ont une adresse IP, et `Invoke-CimMethod` appelle sur chacune une action, `SetTcpipNetbios`. La valeur **2** veut dire « désactivé » :

```powershell
PS C:\Users\Administrator> Get-CimInstance Win32_NetworkAdapterConfiguration -Filter "IPEnabled=TRUE" | Invoke-CimMethod -MethodName SetTcpipNetbios -Arguments @{TcpipNetbiosOptions=2}
ReturnValue PSComputerName
----------- --------------
          0
PS C:\Users\Administrator> Get-CimInstance Win32_NetworkAdapterConfiguration -Filter "IPEnabled=TRUE" | Format-List Description,TcpipNetbiosOptions
Description         : Intel(R) 82540EM Gigabit Ethernet Controller
TcpipNetbiosOptions : 2
```

`ReturnValue 0` signifie que tout s'est bien passé, et `TcpipNetbiosOptions` vaut désormais 2.

### Fermer LLMNR et mDNS : les crieurs publics

Quand Windows cherche une machine que le DNS ne connaît pas, il ne renonce pas. Il demande à la cantonade : « Quelqu'un ici s'appelle-t-il `SRV-ARPEG` ? » C'est le rôle de **LLMNR** (port 5355) et de **mDNS** (port 5353). C'est pratique à la maison pour trouver une imprimante.

::: question
Quel mal y a-t-il à poser une question ?
:::

Le problème, c'est que **n'importe qui peut répondre**. Imaginez que Marie tape mal le nom du serveur. Le DNS ne connaît pas `SRV-ARPEG`. Son poste demande donc à la cantonade, et une machine piégée du même réseau s'empresse de répondre : « c'est moi ! ». Le poste de Marie tente alors de s'y connecter, et lui envoie une preuve de son mot de passe, que le pirate n'a plus qu'à essayer de casser tranquillement chez lui. Cette attaque, l'**empoisonnement LLMNR**, est l'une des premières que tente un intrus déjà entré dans un réseau d'entreprise, parce qu'elle ne demande que de la patience.

Au cabinet, les noms sont donnés par le DNS ou par le fichier `hosts`. Nous pouvons faire taire les crieurs. Le réglage est une **stratégie**, rangée dans le registre :

```powershell
PS C:\Users\Administrator> New-Item "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient" -Force | Out-Null
PS C:\Users\Administrator> Set-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient" -Name EnableMulticast -Value 0 -Type DWord
PS C:\Users\Administrator> Set-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient" -Name EnableMDNS -Value 0 -Type DWord
PS C:\Users\Administrator> Get-ItemProperty "HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient" | Format-List Enable*
EnableMulticast : 0
EnableMDNS      : 0
```

`New-Item` crée la clé des stratégies du client DNS, qui n'existait pas, et les deux valeurs à **0** désactivent l'un et l'autre protocole. Pour bien faire, il faudra le même réglage sur **tous** les postes, car c'est surtout celui qui pose la question qui est en danger. Nous le distribuerons d'un seul geste quand nous aurons un domaine.

### Vérifier, des deux côtés

```powershell
PS C:\Users\Administrator> netstat -an | Select-String "LISTENING|UDP"
  TCP    0.0.0.0:22             0.0.0.0:0              LISTENING
  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING
  TCP    0.0.0.0:445            0.0.0.0:0              LISTENING
  TCP    0.0.0.0:3389           0.0.0.0:0              LISTENING
  TCP    0.0.0.0:5986           0.0.0.0:0              LISTENING
  TCP    0.0.0.0:49664          0.0.0.0:0              LISTENING
  TCP    0.0.0.0:49665          0.0.0.0:0              LISTENING
  TCP    0.0.0.0:49666          0.0.0.0:0              LISTENING
  TCP    0.0.0.0:49667          0.0.0.0:0              LISTENING
  TCP    0.0.0.0:49668          0.0.0.0:0              LISTENING
  TCP    0.0.0.0:49669          0.0.0.0:0              LISTENING
  TCP    [::]:22                [::]:0                 LISTENING
  TCP    [::]:135               [::]:0                 LISTENING
  TCP    [::]:445               [::]:0                 LISTENING
  TCP    [::]:3389              [::]:0                 LISTENING
  TCP    [::]:5986              [::]:0                 LISTENING
  TCP    [::]:49664             [::]:0                 LISTENING
  TCP    [::]:49665             [::]:0                 LISTENING
  TCP    [::]:49666             [::]:0                 LISTENING
  TCP    [::]:49667             [::]:0                 LISTENING
  TCP    [::]:49668             [::]:0                 LISTENING
  TCP    [::]:49669             [::]:0                 LISTENING
  UDP    0.0.0.0:123            *:*
  UDP    [::]:123               *:*
```

Les ports 137, 138, 139, 5353 et 5355 ont disparu. En UDP, il ne reste que l'heure.

Avons-nous cassé quelque chose ? C'est la question à se poser après chaque fermeture. Le partage de la comptabilité doit toujours répondre, par le 445 :

```console
root@srv-sauvegarde:~# smbclient //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'get clients.csv /tmp/clients.csv'
getting file \clients.csv of size 94 as /tmp/clients.csv (940000.0 KiloBytes/sec) (average inf KiloBytes/sec)
```

Et du point de vue du pirate :

```console
user@pc-pirate:~$ nmap -Pn 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-21 10:08 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000081s latency).
Not shown: 998 filtered tcp ports (no-response)
PORT    STATE SERVICE
135/tcp open  msrpc
445/tcp open  microsoft-ds

Nmap done: 1 IP address (1 host up) scanned in 29.60 seconds
```

Le 139 n'est plus là. Dans cette liste, restent le 135 et le 445, ouverts à Internet tout entier. Les six ports RPC sont toujours là, eux aussi : sans `-p-`, `nmap` n'essaie que les mille ports les plus courants, et il ne les a pas demandés. Nous ne pouvons pas arrêter ces programmes : RPC est vital pour Windows, et le partage pour la comptabilité. Il faut donc que quelqu'un, à l'entrée, trie les visiteurs. C'est tout l'objet du prochain chapitre.

### À vous de jouer

**Et chez Marie ?** Nous avons examiné le serveur sous toutes les coutures. Faites le même travail sur `PC-COMPTA`, le poste de Marie : que laisse-t-il écouter ? Pour chaque port, posez la question du chapitre : **qui en a besoin ?** L'un d'eux a été ouvert par nous. Lequel, et quand ?

### Correction

**Et chez Marie ?** La console du poste de Marie, en `Administrator` :

```powershell
PS C:\Users\User> netstat -an | Select-String "LISTENING|UDP"
  TCP    0.0.0.0:22             0.0.0.0:0              LISTENING
  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING
  TCP    0.0.0.0:445            0.0.0.0:0              LISTENING
  TCP    0.0.0.0:5985           0.0.0.0:0              LISTENING
  TCP    0.0.0.0:49664          0.0.0.0:0              LISTENING
  TCP    0.0.0.0:49665          0.0.0.0:0              LISTENING
  TCP    0.0.0.0:49666          0.0.0.0:0              LISTENING
  TCP    0.0.0.0:49667          0.0.0.0:0              LISTENING
  TCP    0.0.0.0:49668          0.0.0.0:0              LISTENING
  TCP    0.0.0.0:49669          0.0.0.0:0              LISTENING
  TCP    192.168.10.20:139      0.0.0.0:0              LISTENING
  TCP    [::]:22                [::]:0                 LISTENING
  TCP    [::]:135               [::]:0                 LISTENING
  TCP    [::]:445               [::]:0                 LISTENING
  TCP    [::]:5985              [::]:0                 LISTENING
  TCP    [::]:49664             [::]:0                 LISTENING
  TCP    [::]:49665             [::]:0                 LISTENING
  TCP    [::]:49666             [::]:0                 LISTENING
  TCP    [::]:49667             [::]:0                 LISTENING
  TCP    [::]:49668             [::]:0                 LISTENING
  TCP    [::]:49669             [::]:0                 LISTENING
  UDP    0.0.0.0:123            *:*
  UDP    0.0.0.0:5353           *:*
  UDP    0.0.0.0:5355           *:*
  UDP    192.168.10.20:137      *:*
  UDP    192.168.10.20:138      *:*
  UDP    [::]:123               *:*
  UDP    [::]:5353              *:*
  UDP    [::]:5355              *:*
```

| Port | Qui en a besoin ? |
|------|-------------------|
| 135, 445 | personne au cabinet : Marie ne partage rien, elle **utilise** le partage du serveur |
| 49664 à 49669 | Windows lui-même : ce sont les postes intérieurs du standard 135, et aucune machine du cabinet n'appelle chez Marie |
| 137, 138 (UDP), 139 | personne, c'est NetBIOS, comme sur le serveur |
| 22 | personne : c'est un choix de notre laboratoire. Sur un vrai poste Windows, le serveur SSH est une option à installer |
| 123 (UDP) | l'horloge du poste, qui doit rester à l'heure |
| 5353, 5355 (UDP) | personne : les crieurs publics |
| 5985 | nous : c'est WinRM, allumé au chapitre 14 |

Le dernier est le plus instructif. Personne ne nous l'a imposé : nous l'avons ouvert un après-midi, pour administrer ce poste à distance, et sans cet exercice nous l'aurions peut-être oublié. C'est ainsi que naissent les ports mystérieux. Il nous servira encore plus loin dans le livre, alors nous le gardons, mais nous le **notons**.

Le piège était de confondre « se connecter à un partage » et « partager ». Pour ouvrir `\\SRV-ARPEGE\Compta`, le poste n'a pas besoin d'écouter sur le 445 : c'est lui qui appelle. Seul celui qui répond au téléphone a besoin d'une sonnerie.

Nous ne changeons rien ici pour l'instant. Les crieurs publics des postes se tairont d'un seul coup quand nous aurons un domaine, et le patron préfère que l'on ne visite pas les bureaux un par un.

::: summary
- Un port ouvert est un **programme qui écoute** ; chaque programme qui écoute agrandit la **surface d'attaque**.
- `netstat -ano` et `Get-NetTCPConnection -State Listen` montrent l'intérieur ; `tasklist /svc` dit quels services se cachent dans un `svchost` ; `nmap` montre l'extérieur. Il faut les deux points de vue.
- `0.0.0.0` et `[::]` : toutes les adresses ; `127.0.0.1` : le serveur seul.
- Pour chaque port : **qui en a besoin ?** Personne : on arrête le programme. Quelques-uns : on le garde, et on trie au pare-feu.
- **135** est le standard de **RPC**, et les ports au-dessus de **49152** sont ses postes intérieurs : on ne les ferme pas, on les cache derrière le pare-feu.
- **NetBIOS** (137 à 139) se coupe carte par carte avec `SetTcpipNetbios`, valeur 2 ; le partage continue par le 445.
- **LLMNR** (5355) et **mDNS** (5353) laissent n'importe qui se faire passer pour un serveur ; `EnableMulticast` et `EnableMDNS` à 0 les font taire.
- Après chaque fermeture, on vérifie que ce qui doit marcher marche encore.
:::
