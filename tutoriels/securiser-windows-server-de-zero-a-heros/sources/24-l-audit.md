# Partie 6 : Savoir ce qui se passe {.part}

::: part-intro
Notre serveur est fermé, entretenu et surveillé une fois par jour. Il reste une question, celle que tout le monde pose après un incident : *que s'est-il passé ?* Windows peut répondre, à condition qu'on lui ait demandé d'écrire, qu'on sache le lire, et que l'intrus n'ait pas emporté le cahier. Cette partie referme les deux derniers défauts de notre état des lieux, l'audit et les journaux, puis vous confie une enquête. Le laboratoire de départ de cette partie est `labs/21-fin-de-la-partie-4.json`, complété par les réglages des chapitres 22 et 23.
:::

## L'audit : qui a fait quoi

Neuf heures. Marie ouvre le partage de la comptabilité : le devis d'un client a disparu. Elle n'y a pas touché. Sophie non plus. Le patron vous regarde :

« Vous qui surveillez tout, dites-moi donc qui l'a effacé. »

Demandons au serveur. Trois numéros d'événement nous intéressent : l'accès à un fichier (4663), le lancement d'un programme (4688), la création d'une tâche planifiée (4698).

{{step:ch24-enquete}}

Rien. Pas « rien de grave » : **rien d'écrit**. Vous allez devoir l'expliquer au patron, et faire en sorte que cela n'arrive plus.

### Ce que Windows écrit tout seul

La liste de ce que Windows note s'appelle la **stratégie d'audit**. Nous l'avions aperçue au chapitre 4, regardons-la de près :

{{step:ch24-politique}}

Chaque ligne est une **sous-catégorie**. Elle peut noter les succès, les échecs, les deux, ou rien du tout. D'origine, Windows Server surveille bien les comptes et les ouvertures de session. Il ne surveille **pas** les fichiers, ni les programmes, ni les tâches planifiées.

::: question
Pourquoi ne pas tout activer d'un coup ?
:::

Parce qu'un serveur qui note tout ne note plus rien d'utile. `Filtering Platform Connection`, par exemple, écrit une ligne à chaque connexion réseau, des dizaines de milliers par jour. Le journal a une taille fixe : le bavardage chasse l'essentiel. Un bon audit choisit peu d'événements, et les lit.

### Qui est entré

Commençons par ce que nous avons déjà. L'événement **4624** est une ouverture de session réussie. Regroupons-les par type :

{{step:ch24-types}}

`Properties[8]` est le neuvième champ de l'événement : le **type d'ouverture**. Vous en connaissez déjà deux :

| Type | Signification |
|------|---------------|
| 2 | devant l'écran et le clavier |
| 3 | par le réseau : un partage, PowerShell à distance |
| 4 | une tâche planifiée |
| 5 | un service |
| 7 | déverrouillage de l'écran |
| 8 | par le réseau, avec un mot de passe envoyé tel quel au serveur |
| 10 | Bureau à distance |

Voici le plus récent, en entier :

{{step:ch24-session}}

Deux parties se ressemblent. *Subject* est le programme qui a **demandé** l'ouverture sur cette machine : le système, quand quelqu'un s'assoit devant l'écran, et personne ici (`S-1-0-0`, un tiret), puisque la demande arrive du réseau. *New Logon* est celui qui est **entré**. On confond les deux une fois, puis plus jamais.

Retenez aussi le **Logon ID**. C'est le ticket de vestiaire de la session : on le retrouve dans tout ce que fait l'utilisateur, jusqu'à sa sortie, l'événement **4634**. L'échec, vous le connaissez depuis longtemps : c'est le **4625**.

Quand le compte qui entre a des pouvoirs d'administrateur, un second événement accompagne le premier :

{{step:ch24-privileges}}

Le **4672** liste les privilèges reçus. `SeDebugPrivilege` permet de fouiller la mémoire des autres programmes, mots de passe compris. Un 4672 à 3 heures du matin mérite qu'on se lève.

### Qui a touché aux comptes

Un intrus qui veut revenir se fabrique volontiers un compte bien à lui. Faisons la même chose, pour voir ce qui s'écrit :

{{step:ch24-compte}}

Tout y est, dans l'ordre : créé (**4720**), ajouté à des groupes (**4732**), supprimé (**4726**). Remarquez qu'effacer le compte n'efface pas son histoire.

Le message complet dit **qui** l'a promu administrateur :

{{step:ch24-membre}}

::: info
Le membre ajouté n'apparaît que par son **SID**, le long numéro qui commence par `S-1-5-21`. C'est normal : Windows note l'identité, pas le nom, puisqu'un nom peut changer. Le 4720 qui précède porte le même SID, et le nom qui va avec.
:::

Reste le verrouillage. Quelqu'un essaie six fois un mauvais mot de passe sur le compte de Sophie, depuis le serveur de sauvegarde :

{{step:ch24-verrou}}

Le cinquième échec a verrouillé le compte, la sixième réponse l'avoue. Côté serveur :

{{step:ch24-verrouille}}

Le **4740** contient le champ le plus utile de tout ce chapitre, *Caller Computer Name* : la machine **d'où viennent** les essais. Neuf fois sur dix, c'est un téléphone ou un lecteur réseau resté sur l'ancien mot de passe. La dixième fois, vous savez où aller.

`net user sophie /active:yes` déverrouille le compte, et le **4767** note que c'est vous.

### Ce qu'il faut allumer

Trois sous-catégories nous manquent, et un réglage de registre :

{{step:ch24-activer}}

- `Process Creation` : chaque programme lancé (**4688**) ;
- `Other Object Access Events` : les tâches planifiées (**4698** et suivants) ;
- `Security System Extension` : l'installation d'un service (**4697**). Le `WinTurbo` du cousin y aurait gagné une ligne de plus.

La valeur `ProcessCreationIncludeCmdLine_Enabled` ajoute au 4688 la **ligne de commande**. Sans elle, on saurait que `net.exe` a tourné. Avec elle, on sait ce qu'on lui a demandé :

{{step:ch24-processus}}

La colonne de gauche dit qui, celle de droite dit quoi. Mais lisez bien la seconde ligne : le mot de passe y est, **en clair**, à la disposition de tous ceux qui lisent le journal.

::: warning
Une fois la ligne de commande enregistrée, ne tapez plus jamais un secret dans une commande. `net user support2 *` le demande sans l'afficher, et `Read-Host -AsSecureString` fait de même en PowerShell.
:::

Au tour des tâches planifiées, la cachette préférée des intrus parce qu'elles survivent à un redémarrage :

{{step:ch24-tache}}

Création et suppression, avec l'auteur. Le message complet contient toute la définition de la tâche, donc le programme qu'elle lançait, même si elle n'existe plus.

### Qui a lu le fichier des clients

Il est temps de répondre au patron. La sous-catégorie s'appelle `File System`. On l'allume, on lit le fichier, on regarde :

{{step:ch24-fichiers}}

Toujours rien ! Et c'est voulu. Un serveur ouvre des milliers de fichiers par minute ; s'il fallait tous les noter, le disque n'y suffirait pas. Il faut donc une **seconde** condition : dire quels fichiers comptent.

Chaque fichier porte déjà une liste qui dit qui a le **droit** d'y toucher. C'est la DACL, celle du chapitre 7. Il en a une autre, vide d'origine, qui dit quels accès doivent être **notés** : la **SACL**. La première est le videur, la seconde est le registre à l'entrée.

{{step:ch24-sacl}}

La règle se lit de gauche à droite :

- `Everyone` : on surveille tout le monde. L'intrus ne préviendra pas du compte qu'il utilise ;
- `ReadData,WriteData,Delete` : lire, écrire, effacer. Rien d'autre ;
- `ContainerInherit,ObjectInherit` : la règle descend dans les sous-dossiers et les fichiers ;
- `Success,Failure` : les accès réussis **et** les refus.

La dernière ligne le confirme : `clients.csv`, qui existait bien avant nous, a reçu la règle par **héritage**.

::: info
Le `-Audit` de `Get-Acl` n'est pas décoratif : lire une SACL est un pouvoir d'administrateur, et il faut le demander.
:::

Laissons maintenant la comptabilité travailler. Marie copie la liste des clients et dépose un devis ; un peu plus tard, Sophie l'efface :

{{step:ch24-journee}}

Le serveur a-t-il vu quelque chose ?

{{step:ch24-qui}}

Voilà la réponse que le patron attendait : une heure, un nom, un verbe, un fichier. Le petit dictionnaire `$sens` traduit le **masque d'accès**, un code qui résume ce qui a été fait. Trois valeurs suffisent au quotidien :

| Masque | Texte de Windows | En français |
|--------|------------------|-------------|
| `0x1` | `ReadData` | lire |
| `0x6` | `WriteData`, `AppendData` | écrire |
| `0x10000` | `DELETE` | effacer |

Et l'événement d'origine :

{{step:ch24-message}}

*Process ID* vaut `0x4` et le nom du programme est vide. C'est la signature d'un accès **par le partage** : c'est Windows lui-même, le processus numéro 4, qui ouvre le fichier pour le compte de Sophie. Si le fichier avait été effacé sur le serveur, vous liriez `pwsh.exe` ou `explorer.exe`.

::: question
Et si Sophie jure que ce n'était pas elle ?
:::

Elle a peut-être raison. Le journal connaît des **comptes**, pas des personnes. Il prouve qu'on a utilisé le mot de passe de Sophie. C'est aussi pour cela que nous avons donné à chacun le sien : un compte partagé rend l'audit inutile.

### Combien ça coûte

Toute surveillance se paie en lignes. Comptons-les :

{{step:ch24-bruit}}

Refaites ce compte après une journée normale. Si un numéro écrase tous les autres, posez-vous une seule question : *l'ai-je déjà lu ?* Si la réponse est non, restreignez la règle, ou éteignez la sous-catégorie.

Pour nous, la règle porte sur **un** dossier, celui qui ferait mal. Auditer `C:\` en entier est l'erreur classique : en une heure, le journal ne parle plus que de Windows.

### Garder la recette, protéger le cahier

La stratégie d'audit est un réglage comme les autres, qu'un visiteur peut défaire. Mettons-en une copie avec nos inventaires :

{{step:ch24-sauver}}

`auditpol /restore /file:` la remettra en place.

Il reste un trou, et il est de taille. Si vous étiez l'intrus, que feriez-vous en partant ?

{{step:ch24-effacer}}

Une commande, et des semaines d'histoire ont disparu : les connexions, les comptes, le devis effacé par Sophie. Windows proteste à sa façon, en écrivant un **1102** en tête du journal vide, avec le nom du coupable. Vous savez **qu'on** a effacé, et avec quel compte. Mais vous ne saurez jamais **quoi**.

C'est une alarme, pas une preuve. Le défaut n° 9 est fermé, et le n° 10 vient de vous montrer pourquoi il figurait dans la liste. Au prochain chapitre, les journaux déménagent.

### À vous de jouer

**1. Le cahier muet.** Un collègue a trouvé que le serveur « écrivait beaucoup », et il a fait un peu de silence. Quelqu'un lit ensuite le fichier des clients :

{{step:ch24-exo-muet}}

Oubliez que vous venez de lire la commande. Vous savez seulement que `C:\Administration\audit.csv` contient la bonne recette. Trouvez ce qui a changé, qui l'a changé, et remettez tout en place d'un seul geste. Un indice : Windows note tout changement de la stratégie d'audit sous le numéro **4719**.

**2. Deux lectures, deux traces.** Sophie copie `clients.csv` depuis le réseau. Au même moment, vous l'ouvrez dans la console du serveur. Deux événements 4663 s'écrivent. Quel champ sera différent, en dehors du nom de compte ? Répondez avant de regarder.

### Correction

**1. Le cahier muet.** On photographie la stratégie du moment, et on la compare à la bonne :

{{step:ch24-exo-comparer}}

La flèche `<=` montre la ligne de notre recette, `=>` celle du serveur : `File System` est passé à `No Auditing`. Et l'événement **4719**, « la stratégie d'audit a été modifiée », donne le nom du coupable. Windows écrit celui-ci même quand on lui demande de se taire : faire taire un témoin, c'est déjà un témoignage.

Pas besoin de retrouver la bonne ligne `auditpol /set` :

{{step:ch24-exo-restaurer}}

L'erreur classique est de tout réactiver « pour être sûr ». Vous auriez réparé le silence en inventant le vacarme. Notez aussi ce qui est perdu pour de bon : la lecture du fichier, tout à l'heure, n'a laissé aucune trace. On répare l'avenir, jamais le passé.

**2. Deux lectures, deux traces.** Sophie se sert par le réseau :

{{step:ch24-exo-sophie}}

Puis c'est notre tour, et nous comparons :

{{step:ch24-exo-qui}}

Pour Sophie, processus `0x4` et pas de programme : c'est Windows qui a ouvert le fichier à sa place, à travers le partage. Pour nous, `pwsh.exe`, avec son numéro. Vous savez donc, sans interroger personne, si le coupable était devant le serveur ou de l'autre côté du câble.

::: summary
- Windows n'écrit que ce qu'on lui demande : `auditpol /get` montre la **stratégie d'audit**, `auditpol /set` la change.
- D'origine : les comptes (**4720**, **4732**, **4726**, **4740**) et les sessions (**4624**, **4625**, **4634**, **4672**). À ajouter : programmes (**4688**), services (**4697**), tâches (**4698**), fichiers (**4663**).
- Le **4740** donne la machine d'où viennent les essais, dans *Caller Computer Name*.
- La ligne de commande dans le 4688 est précieuse, mais elle contient aussi les mots de passe qu'on y tape.
- Auditer un fichier demande **deux** réglages : la sous-catégorie `File System` et une règle dans la **SACL**.
- On surveille peu de choses, mais on les lit. Auditer tout le disque revient à ne rien auditer.
- Un journal connaît des comptes, pas des personnes.
- Effacer le journal laisse un **1102**, et rien d'autre.
:::
