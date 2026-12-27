# Partie 3 : L'accès à distance {.part}

::: part-intro
Un serveur ne s'administre pas assis devant lui : il est dans un placard, une baie ou un centre de données, et l'administrateur travaille depuis son bureau. Dans cette partie, nous allons ouvrir les portes qui permettent de le piloter à travers le réseau : le Bureau à distance, SSH et PowerShell à distance. Pour chacune, nous verrons d'abord comment elle fonctionne, puis comment la verrouiller, car ce sont aussi les portes que les attaquants essaient en premier. Le laboratoire de départ de cette partie est `labs/10-fin-de-la-partie-2.json`.
:::

## Le Bureau à distance

Jusqu'ici, nous avons tout fait **devant** le serveur : chaque commande du livre était tapée dans la console de `SRV-ARPEGE`. Dans la vraie vie, personne ne travaille ainsi. Le serveur est rangé dans un placard du cabinet, et le technicien reste à son bureau. Il lui faut un moyen d'ouvrir une session sur le serveur **à travers le réseau**, comme s'il était assis devant.

Sous Windows, ce moyen s'appelle le **Bureau à distance** (*Remote Desktop*). C'est aussi, de très loin, la porte d'entrée préférée des attaquants : un Bureau à distance ouvert sur Internet avec un mot de passe faible, c'est l'une des premières causes d'intrusion dans les petites entreprises. Ce chapitre vous apprend à vous en servir et à comprendre ce qui se passe ; le suivant vous apprendra à le verrouiller.

### Comment ça marche ?

Le Bureau à distance repose sur un protocole, **RDP** (*Remote Desktop Protocol*), et sur un service du serveur, **TermService** (« Services Bureau à distance »). Le principe :

1. sur votre poste, un programme client, `mstsc` (*Microsoft Terminal Services Client*), se connecte au port **TCP 3389** du serveur ;
2. les deux machines établissent un tunnel chiffré (TLS), puis le client envoie votre nom et votre mot de passe **dans** ce tunnel ;
3. si le serveur les accepte, il ouvre pour vous une **session** : un bureau complet, avec ses programmes, qui tourne sur le serveur ;
4. le serveur envoie l'image de l'écran au client ; le client renvoie vos frappes au clavier et vos clics.

Rien ne s'exécute sur votre poste : il ne fait qu'afficher. Les programmes, les fichiers et les droits sont ceux du serveur.

::: info
Dans le simulateur, il n'y a pas d'écran graphique : la fenêtre du Bureau à distance est représentée par une **console PowerShell ouverte sur le serveur**, comme si vous aviez lancé PowerShell dans la session distante. Vos frappes et ses réponses voyagent vraiment par le réseau, chiffrées, entre les deux machines.
:::

### Les trois conditions

Pour qu'un serveur accepte les connexions du Bureau à distance, trois conditions doivent être réunies. Vérifions-les sur `SRV-ARPEGE`, depuis sa console :

{{step:ch11-conditions}}

- le service `TermService` **tourne** (`Running`) ;
- la valeur `fDenyTSConnections` (« refuser les connexions ») vaut **0** : les connexions ne sont pas refusées. C'est elle que nous avions relevée au chapitre 4 ;
- la règle de pare-feu `RemoteDesktop-UserMode-In-TCP` est **activée**.

Le résultat se voit avec `netstat` : le serveur **écoute** sur le port 3389, sur toutes ses adresses. La configuration de cet écouteur se trouve dans une clé du registre, `RDP-Tcp` :

{{step:ch11-rdp-tcp}}

`fEnableWinStation` vaut 1 : l'écouteur est actif. `PortNumber` vaut 3389 : c'est le port d'écoute. Nous verrons au chapitre suivant ce que vaut, en sécurité, le fait de le changer.

### Qui a le droit d'entrer ?

Ouvrir une session à distance est un **droit utilisateur**, comme ceux du chapitre 9 : `SeRemoteInteractiveLogonRight`, « Autoriser l'ouverture de session par les services Bureau à distance ». Voyons à qui il est donné :

{{step:ch11-droit}}

Deux SID : `S-1-5-32-544`, le groupe **Administrators**, et `S-1-5-32-555`, le groupe **Remote Desktop Users** (« Utilisateurs du Bureau à distance »), que nous avions croisé au chapitre 5. Par défaut, ce second groupe est vide. Autrement dit : seuls les administrateurs peuvent se connecter, et pour qu'un simple utilisateur le puisse, il suffit de l'ajouter au groupe **Remote Desktop Users**, sans lui donner aucun autre pouvoir.

### Première connexion

Passons sur `PC-ADMIN`, le poste d'administration. Le technicien du cabinet va se connecter au serveur avec son compte nominatif `adm-tech`, créé au chapitre 5. La commande est `mstsc`, suivie de `/v:` et du nom ou de l'adresse du serveur. Comme `PC-ADMIN` et `SRV-ARPEGE` ne sont pas sur le même réseau, nous donnons l'adresse :

{{step:ch11-mstsc}}

La fenêtre « Windows Security » demande les identifiants. Le mot de passe ne s'affiche pas, bien sûr. Puis la session s'ouvre, et nous voici dans une console PowerShell... sur le serveur. L'invite a changé (`C:\Users\adm-tech`), mais elle ne dit pas sur quelle machine nous sommes ; demandons-le, et regardons le jeton de la session. Au chapitre 9, le tableau de `whoami /groups` débordait de l'écran ; l'option `/fo list` (*format list*) l'imprime plutôt groupe par groupe :

{{step:ch11-ou-suis-je}}

`hostname` répond `SRV-ARPEGE` : nous sommes bien sur le serveur, en tant que `SRV-ARPEGE\adm-tech`. Regardez maintenant le jeton : à la place de `CONSOLE LOGON`, qui signalait au chapitre 9 une session ouverte devant la machine, on trouve **`NT AUTHORITY\REMOTE INTERACTIVE LOGON`**. Windows sait que cette session vient du réseau, et on peut s'en servir pour accorder ou refuser des droits.

Remarquez aussi la première ligne : `Medium Mandatory Level`, et `BUILTIN\Administrators` marqué *Group used for deny only*. `adm-tech` est administrateur, mais l'UAC du chapitre 9 s'applique aussi au Bureau à distance : la session démarre avec le jeton **filtré**, et il faut demander l'élévation pour agir en administrateur.

### Les sessions

Un serveur peut porter plusieurs sessions à la fois. La commande `qwinsta` (*query WINdows STAtion*) les liste :

{{step:ch11-qwinsta}}

| Ligne | Ce que c'est |
|-------|--------------|
| `services`, ID 0 | la session des services ; personne ne s'y connecte |
| `console`, ID 1 | la session ouverte devant l'écran du serveur, ici celle d'`Administrator` |
| `rdp-tcp#0`, ID 2 | **notre** connexion ; le `>` indique la session d'où la commande a été tapée |
| `rdp-tcp`, ID 65536 | l'écouteur lui-même, qui attend (`Listen`) les connexions suivantes |

Le nom `rdp-tcp#0` est celui de la **connexion** ; le numéro 2 est celui de la **session**. La nuance va compter dans un instant. Une autre commande, `quser` (*query USER*), ne montre que les sessions qui ont un utilisateur, avec le temps d'inactivité et l'heure d'ouverture :

{{step:ch11-quser}}

Le point dans la colonne `IDLE TIME` signifie « actif il y a moins d'une minute ». La console, elle, affiche `none`.

### Marie veut se connecter

Marie, la comptable, a besoin d'utiliser le logiciel de comptabilité installé sur le serveur. Depuis son poste `PC-COMPTA`, elle essaie :

{{step:ch11-marie-refusee}}

Refusé. Marie n'est plus administratrice depuis le chapitre 5 (et c'est tant mieux), et elle n'est pas dans **Remote Desktop Users**. Le serveur a vérifié son mot de passe, qui est bon, puis le droit d'ouverture de session à distance, qu'elle n'a pas. Côté serveur, cet échec laisse une trace :

{{step:ch11-marie-4625}}

C'est un **4625** de type d'ouverture **10**, le type du Bureau à distance, avec le statut `0xC000015B` : « l'utilisateur n'a pas reçu le type d'ouverture de session demandé ». Nous l'avions déjà rencontré au chapitre 9, pour un refus par le réseau. Le premier `Account Name`, `SRV-ARPEGE$`, est le **sujet** : le compte de la machine elle-même, qui a fait la vérification ; le second est le compte visé, `marie`. La ligne `Source Network Address` donne l'adresse du poste d'où venait la tentative : `192.168.10.20`, le poste de Marie. Le mot de passe était bon, c'est le droit qui manquait.

Donnons-lui ce droit, et seulement celui-là :

{{step:ch11-marie-rdu}}

Et Marie réessaie :

{{step:ch11-marie-entre}}

Cette fois, la session s'ouvre. Regardons son jeton, sous une troisième forme : `/fo csv` imprime les groupes au format CSV, que `ConvertFrom-Csv` transforme en objets PowerShell. On peut alors n'en garder que deux colonnes avec `Format-Table`, comme au chapitre 3 :

{{step:ch11-marie-jeton}}

On y trouve `BUILTIN\Remote Desktop Users`, le groupe qui lui a ouvert la porte, et `SRV-ARPEGE\Comptables`, celui qui lui donne accès aux fichiers de la comptabilité. Et rien de plus : pas d'administration.

::: warning
La tentation est grande d'ajouter quelqu'un au groupe **Administrators** « pour qu'il puisse se connecter ». C'est exactement l'erreur que nous avons corrigée au chapitre 5. Pour ouvrir le Bureau à distance à quelqu'un, le bon groupe est **Remote Desktop Users**.
:::

### Se déconnecter n'est pas fermer sa session

Marie se place dans le dossier de la comptabilité, puis quitte le Bureau à distance avec `tsdiscon` (*Terminal Services DISCONnect*), l'équivalent de fermer la fenêtre :

{{step:ch11-marie-tsdiscon}}

Elle est revenue sur son poste. Mais regardez ce que voit le serveur, depuis la session du technicien :

{{step:ch11-session-dormante}}

La session de Marie est toujours là, avec l'ID 3, dans l'état `Disc` (*disconnected*, déconnectée), et sans nom de connexion. Ses programmes tournent toujours, ses fichiers ouverts le sont toujours. C'est voulu : si la connexion coupe en plein travail, rien n'est perdu. Quand Marie se reconnecte, elle **retrouve** sa session :

{{step:ch11-marie-reprend}}

Pas de nouvelle bannière PowerShell, et l'invite est restée dans `C:\Compta` : c'est la même session, toujours l'ID 3, rattachée à une nouvelle connexion (`rdp-tcp#3` : la `rdp-tcp#1` a servi à son essai refusé, la `rdp-tcp#2` est celle qu'elle vient de fermer). Pour la fermer vraiment, il faut **se déconnecter de sa session** (*log off*) avec la commande `logoff`, tapée dans la session. Mais Marie est pressée, et elle ferme encore la fenêtre :

{{step:ch11-marie-oublie}}

::: question
Et si on oublie de fermer sa session ?
:::

Elle reste ouverte, parfois des semaines. C'est un problème de sécurité : une session ouverte, c'est un jeton vivant, des programmes qui tournent avec les droits de l'utilisateur, et quelqu'un qui pourrait la reprendre. Un administrateur peut fermer la session d'un autre, toujours avec `logoff`, en donnant l'ID de la session.

Mais pas n'importe laquelle. Le technicien essaie d'abord, depuis sa propre session, de fermer la session console :

{{step:ch11-console-protegee}}

La session console est protégée : on ne peut ni la déconnecter ni la fermer à distance, et Windows répond par l'erreur 5, « accès refusé ».

Et la session de Marie ? Fermer la session d'un autre utilisateur demande le **contrôle total** sur cette session, qui n'est accordé qu'au groupe Administrators. Or la session du technicien porte un jeton filtré par l'UAC, où ce groupe ne sert qu'à refuser. Il faudrait donc d'abord élever ses droits. Le plus simple est ici de le faire depuis la console du serveur, ouverte en `Administrator` :

{{step:ch11-admin-logoff}}

La session de Marie a disparu. Le technicien a fini ; il ferme **sa** session proprement, avec `logoff` sans argument, qui ferme la session courante :

{{step:ch11-tech-logoff}}

Le voilà revenu sur `PC-ADMIN`.

### Les traces dans le journal

Chaque ouverture de session par le Bureau à distance laisse un **4624** de type 10, chaque fermeture un **4634**. Mais les déconnexions et les reconnexions (événements **4779** et **4778**) n'apparaissent pas : elles relèvent de la sous-catégorie d'audit « Other Logon/Logoff Events », qui n'est **pas auditée** par défaut :

{{step:ch11-audit}}

Trois ouvertures : celle du technicien, la première de Marie, et sa reconnexion, car Windows vérifie de nouveau son identité avant de lui rendre sa session. Deux fermetures seulement, puisqu'il n'y a jamais eu que deux sessions. Et rien qui dise que Marie est partie puis revenue : trois 4624 pour deux sessions, c'est au lecteur du journal de le deviner. Nous reprendrons l'audit en entier dans la partie consacrée aux journaux. Pour l'instant, retenez qu'un journal ne contient que ce qu'on lui a demandé de noter.

### À vous de jouer

**Trois conditions, une panne.** Un collègue est passé sur le serveur et a « fait un petit réglage de rien du tout ». Depuis, voici ce que voit le technicien :

{{step:ch11-exo-refus}}

Au début du chapitre, nous avons vu qu'il faut trois choses pour que le Bureau à distance réponde : un service, un réglage du registre, une règle de pare-feu. Laquelle manque ? Vérifiez les trois **avant** de toucher à quoi que ce soit, puis réparez. Vous savez lire une valeur du registre avec `Get-ItemProperty` ; pour l'écrire, c'est `Set-ItemProperty`, avec `-Name` et `-Value`.

(Pour avoir la même panne chez vous, tapez d'abord la toute première commande de la correction, en plissant les yeux.)

### Correction

**Trois conditions, une panne.** Avouons-le : le collègue, c'était nous. Voici son petit réglage, et ce qu'il devient dans la liste des ports :

{{step:ch11-exo-panne}}

Plus personne n'écoute sur le 3389. Passons les trois conditions en revue :

{{step:ch11-exo-reparer}}

Le service tourne, la règle est active, `fDenyTSConnections` vaut **1** : c'est lui. Remis à 0, le port revient aussitôt, sans redémarrage.

L'erreur classique est de commencer par « désactiver le pare-feu, pour voir ». Ici, cela n'aurait rien changé, et le serveur serait resté grand ouvert pendant que vous cherchiez ailleurs. Le message de `mstsc`, lui, ne vous aide pas beaucoup : il propose trois causes et vous laisse choisir. On regarde, puis on touche.

Le technicien peut-il de nouveau entrer ?

{{step:ch11-exo-revenu}}

Tout est comme avant l'exercice, et il a refermé sa session derrière lui.

::: summary
- Le Bureau à distance (RDP) écoute sur le port **TCP 3389** ; il exige le service `TermService`, `fDenyTSConnections` à **0** et la règle de pare-feu `RemoteDesktop-UserMode-In-TCP`. Le port est la valeur `PortNumber` de la clé `RDP-Tcp`.
- Le droit d'entrer est `SeRemoteInteractiveLogonRight`, donné à **Administrators** et à **Remote Desktop Users** : pour ouvrir le Bureau à distance à un utilisateur, on l'ajoute à **Remote Desktop Users**, jamais à **Administrators**.
- `mstsc /v:serveur` ouvre une session distante. Son jeton porte `REMOTE INTERACTIVE LOGON`, et l'UAC s'y applique comme à la console. `whoami /groups /fo list` ou `/fo csv` le lisent sans déborder de l'écran.
- `qwinsta` liste les sessions, `quser` les utilisateurs connectés ; `tsdiscon` **déconnecte** (la session reste vivante), `logoff` **ferme** la session. La session console ne peut être ni déconnectée ni fermée à distance.
- Un refus faute de droit laisse un **4625** de type 10 au statut `0xC000015B`, avec l'adresse du poste d'origine ; les déconnexions (4779) et reconnexions (4778) ne sont notées que si l'audit « Other Logon/Logoff Events » est activé.
:::
