# Windows Server et Active Directory — un parcours guidé dans l'entreprise « Boreal Industries »

> **Ce tutoriel est fait pour toi qui débutes.** Tu n'as besoin de connaître ni Active Directory, ni PowerShell avancé : on part d'un réseau où les machines ont une adresse IP et rien d'autre, et on construit **un domaine d'entreprise complet** — contrôleurs de domaine, sites, DNS, DHCP, comptes, groupes, partages de fichiers, stratégies de groupe — puis on **provoque une panne de réplication et on la répare**.

> **Ce tutoriel n'a pas été écrit à la main.** Chaque bloc de sortie est la réponse **réelle** du simulateur, capturée en rejouant toutes les commandes sur le lab de départ rouvert depuis `labs/boreal-ad/topology-depart.json`. Un test (`src/__tests__/unit/labs/boreal-ad-tutorial.test.ts`) refait ce parcours à chaque modification du simulateur : si une commande cessait de produire ce que le tutoriel annonce, il échouerait. À la fin, il vérifie aussi que l'annuaire construit à la main passe les mêmes quinze vérifications que le lab fini (`labs/boreal-ad/topology.json`). Les dates, les identifiants (SID, GUID) et les adresses de bail changent d'une exécution à l'autre ; la structure, elle, ne change pas.

---

## Le lab

Boreal Industries est une PME de deux sites : le **siège de Paris** et un **site de Lyon**, reliés par un routeur Cisco.

| Machine | Rôle | Site | Adresse |
|---|---|---|---|
| `R-BOREAL` | routeur Cisco, une patte par site | — | 10.30.10.1 (Paris), 10.30.20.1 (Lyon) |
| `DC1` | premier contrôleur de domaine, DNS, DHCP | Paris | 10.30.10.10 |
| `FS1` | serveur de fichiers (membre du domaine) | Paris | 10.30.10.20 |
| `WS1` | poste de travail | Paris | DHCP (10.30.10.100…200) |
| `DC2` | second contrôleur de domaine | Lyon | 10.30.20.10 |
| `WS2` | poste de travail | Lyon | DHCP, **relayé par le routeur** (10.30.20.100…200) |

Le domaine s'appellera `boreal.local` (nom court `BOREAL`). Trois employés : **Awa** (comptabilité), **René** (ressources humaines) et **Tidiane** (informatique).

Ouvre `labs/boreal-ad/topology-depart.json` dans le simulateur : toutes les machines sont câblées et adressées, **aucun rôle Windows n'est installé**. C'est notre point de départ. Le lab fini est dans `labs/boreal-ad/topology.json` — tu peux l'ouvrir pour comparer avec ce que tu auras construit.

### Comment lire les blocs de code

- `PS C:\Users\Administrator>` : une commande tapée dans **PowerShell** sur la machine indiquée dans le titre de l'étape ;
- la suite du bloc est ce que la machine répond **réellement** ;
- `R-BOREAL` se pilote en ligne de commande Cisco.

---

## Chapitre 1 — Regarder avant de toucher

🎯 **Objectif** : vérifier que le réseau est sain **avant** d'y installer quoi que ce soit. Un domaine qui se comporte mal vient presque toujours d'un réseau mal adressé.

🧠 **Comprendre** : Active Directory ne fonctionne que si les machines **se voient** et **se trouvent par leur nom**. On contrôle donc d'abord l'adressage et le routage.

🔧 **Manipuler** — l'identité de `DC1`, puis un ping de Paris vers le routeur et vers Lyon :

{{step:carte-dc1}}

{{step:carte-routeur}}

Le TTL passe de 255 (le routeur répond lui-même) à 127 (le paquet a traversé un routeur) : c'est la preuve que Lyon est bien **derrière** `R-BOREAL`.

{{step:carte-r-boreal}}

✅ **À retenir** : un ping qui traverse le routeur est le premier test d'un lab à deux sites. S'il échoue, inutile d'aller plus loin.

---

## Chapitre 2 — Créer le domaine

🎯 **Objectif** : transformer `DC1` en contrôleur de domaine et créer la **forêt** `boreal.local`.

🧠 **Comprendre** :
- Un **domaine** est une frontière d'administration ; une **forêt** est un ensemble de domaines qui partagent un schéma. Ici : une forêt, un domaine.
- Un **contrôleur de domaine** (DC) héberge l'annuaire (la base des comptes, des groupes, des machines) et authentifie par **Kerberos**.
- L'installation du rôle (`AD-Domain-Services`) copie les binaires ; la **promotion** (`Install-ADDSForest`) crée réellement le domaine.

🔧 **Manipuler**

{{step:role-ad}}

Le compte `Administrator` de cette machine va devenir l'administrateur de tout le domaine, **avec le mot de passe qu'il a aujourd'hui**. Donnons-lui-en un vrai avant de promouvoir :

{{step:mot-de-passe-dc1}}

{{step:foret}}

👀 **Lire la sortie** : `Success.`, puis la promotion redémarre le serveur toute seule. Au retour, le domaine est actif. Le mot de passe donné à `-SafeModeAdministratorPassword` n'est pas celui du domaine : il sert au mode de réparation de l'annuaire, le jour où il ne démarre plus. Dans ce lab, les deux sont identiques pour n'en retenir qu'un ; dans la vraie vie, on les choisit différents.

{{step:verif-foret}}

Les trois commandes disent la même chose sous trois angles : le domaine (`DNSRoot`, `PDCEmulator`…), la forêt (`SchemaMaster`, `DomainNamingMaster`) et la liste des contrôleurs. `DC1` porte **tous** les rôles de maître d'opérations (FSMO) :

{{step:fsmo}}

{{step:dcdiag-dc1}}

`dcdiag` exécute des tests de santé ; chaque ligne `passed test …` est un voyant vert.

🧠 **Pourquoi le DNS apparaît ici** : un client trouve un contrôleur en interrogeant le DNS, pas en connaissant son adresse. La promotion a donc créé la zone `boreal.local` et y a écrit les **enregistrements SRV** que les clients cherchent :

{{step:dns-srv}}

⚠️ **Piège** : un domaine sans DNS fonctionnel est un domaine cassé. Quand « rien ne marche » dans AD, regarde d'abord le DNS.

✅ **À retenir** : forêt → domaine → contrôleur. `dcdiag` et `netdom query fsmo` sont les deux premières commandes de diagnostic.

---

## Chapitre 3 — Les sites : dire à AD où sont les machines

🎯 **Objectif** : décrire la géographie du réseau pour qu'AD sache **qui est proche de qui**.

🧠 **Comprendre** :
- Un **site** est un ensemble de réseaux bien reliés (un LAN). Un **sous-réseau** est rattaché à un site. Un **lien de site** décrit comment deux sites échangent, avec un **coût** et une **fréquence de réplication**.
- Dans un même site, les contrôleurs se préviennent **presque aussitôt** (15 secondes). Entre deux sites, ils **respectent la fréquence du lien** pour ne pas saturer la liaison.

🔧 **Manipuler** — on crée `LYON` et on rattache les deux sous-réseaux à leur site (Paris reste dans le site initial), puis on déclare le lien :

{{step:sites}}

{{step:lien-de-site}}

👀 **Lire la sortie** : `ReplicationFrequencyInMinutes : 15` — c'est ce chiffre qui rythmera la réplication entre Paris et Lyon au chapitre 5.

⚠️ **Piège** : créer les sites **avant** de promouvoir `DC2`. Un contrôleur promu sans site existant atterrit dans le site par défaut et il faut ensuite le déplacer.

---

## Chapitre 4 — Un second contrôleur à Lyon

🎯 **Objectif** : ajouter `DC2` dans le site de Lyon, pour que Lyon puisse travailler même si la liaison avec Paris tombe.

🧠 **Comprendre** : un contrôleur supplémentaire ne crée rien : il **copie** l'annuaire d'un contrôleur existant (la *synchronisation initiale*), puis reçoit les changements en continu. Il est promu directement dans le site `LYON`.

🔧 **Manipuler**

{{step:role-ad-dc2}}

{{step:promotion-dc2}}

{{step:verif-dc2}}

👀 **Lire la sortie** :
- `Get-ADDomainController` liste maintenant **deux** contrôleurs, chacun dans son site ;
- `repadmin /showrepl` montre le **partenaire de réplication** de `DC2` (`DC1`) et le résultat de la dernière tentative ; le nom du site, devant celui du partenaire, montre que la relation traverse deux sites ;
- `repadmin /replsummary` résume l'état : `0 / 1  Fails 0` signifie zéro échec sur une tentative.

Les deux contrôleurs se connaissent aussi par leur **nom** : la zone DNS de chacun contient désormais les enregistrements de l'autre.

{{step:dns-dc2}}

`nltest /dclist` donne la vue « annuaire » : qui sont les contrôleurs, dans quel site, et lequel porte le rôle d'émulateur PDC.

✅ **À retenir** : promouvoir = copier puis répliquer. Un DC se vérifie avec `Get-ADDomainController`, `repadmin /showrepl` et `nltest /dclist`.

---

## Chapitre 5 — L'organisation : unités, groupes, comptes

🎯 **Objectif** : ranger l'annuaire et créer les comptes des trois employés avec une règle simple : **on donne les droits aux groupes, jamais aux personnes**.

🧠 **Comprendre** :
- Une **unité d'organisation** (OU) est un dossier de l'annuaire. Elle sert à **déléguer** l'administration et à **cibler** des stratégies de groupe.
- Un **groupe global** (`GG-…`) rassemble des comptes. On mettra les groupes dans les droits d'accès des dossiers.

🔧 **Manipuler** — l'arborescence, puis les groupes :

{{step:ou-structure}}

`-SearchBase` limite la recherche à une branche : les contrôleurs de domaine (`Domain Controllers`) n'apparaissent pas parce qu'ils sont hors de `Boreal`.

{{step:groupes}}

{{step:comptes}}

👀 **Lire la sortie** : `UserPrincipalName` est le nom de connexion « courriel » (`acompta@boreal.local`) ; `DistinguishedName` est l'adresse complète de l'objet dans l'arbre. La dernière fiche montre les membres du groupe `GG-Compta`.

🔧 **Une politique de mots de passe**

{{step:politique-mdp}}

Douze caractères minimum, complexité exigée, verrouillage du compte après cinq échecs. C'est la politique **par défaut du domaine**.

🔧 **Chercher** — `-Filter` accepte une expression :

{{step:filtres}}

⚠️ **Piège** : une recherche sans `-SearchBase` parcourt **tout** le domaine, y compris les comptes de service (`krbtgt`, `Administrator`). Borne toujours tes recherches.

✅ **À retenir** : OU pour ranger, groupes pour les droits, politique de mots de passe pour tout le domaine.

---

## Chapitre 6 — La réplication, pour de vrai

🎯 **Objectif** : **voir** un changement traverser les deux sites, et comprendre pourquoi il met du temps.

🧠 **Comprendre** : tout ce que tu as créé au chapitre 5 l'a été sur `DC1`. `DC2` ne le sait pas encore. Dans AD :
- entre **deux contrôleurs d'un même site**, celui qui change **prévient** l'autre après **15 secondes** et celui-ci vient chercher la modification ;
- entre **deux sites**, il n'y a pas de notification : la modification attend la **fréquence du lien de site** — **15 minutes** ici.

`DC1` est à Paris et `DC2` à Lyon : c'est la deuxième règle qui s'applique. Regarde.

🔧 **Manipuler** — sur `DC2`, le compte d'Awa existe-t-il ?

{{step:replication-avant}}

Rien (la sortie est vide) : normal, on vient de le créer. Seize secondes plus tard — assez pour un même site, **pas** pour un autre site :

{{step:replication-15s}}

Toujours rien. Quinze minutes plus tard :

{{step:replication-15min}}

Le compte est arrivé, avec son identifiant (`SID`) d'origine : `DC2` a reçu **le même objet**, pas une copie recréée.

🔧 **Forcer la réplication** — quand on ne veut pas attendre (un compte à créer en urgence, un test) :

{{step:replication-forcee}}

`/AdeP` : toutes les partitions, ce contrôleur **pousse** vers ses partenaires. La réponse `SyncAll terminated with no errors.` signifie que `DC2` a été prévenu et est venu chercher ce qui lui manquait.

⚠️ **Piège** : se dire « mon compte n'existe pas sur l'autre site, c'est cassé ». Avant de conclure, compare le temps écoulé à la fréquence du lien de site.

✅ **À retenir** : même site ≈ 15 s ; autre site = fréquence du lien ; `repadmin /syncall /AdeP` pour ne pas attendre.

---

## Chapitre 7 — DHCP, et le relais de Lyon

🎯 **Objectif** : donner leur adresse automatiquement aux postes, **y compris à Lyon** qui n'a pas de serveur DHCP.

🧠 **Comprendre** : une demande DHCP est un message diffusé (*broadcast*) : un routeur ne le fait pas traverser. À Lyon, le routeur doit donc **relayer** la demande vers `DC1`, grâce à `ip helper-address`. `DC1` choisit **l'étendue** d'après l'adresse du relais : il sait ainsi qu'il répond à un poste de Lyon.

🔧 **Manipuler** — le rôle et les deux étendues sur `DC1` :

{{step:role-dhcp}}

Le relais sur l'interface Lyon du routeur :

{{step:relais-dhcp}}

Puis chaque poste demande son bail :

{{step:bail-ws1}}

{{step:bail-ws2}}

{{step:baux-sur-dc1}}

👀 **Lire la sortie** : `WS1` reçoit une adresse de l'étendue PARIS, `WS2` une adresse de l'étendue LYON, **bien que `DC1` soit à Paris** : c'est le relais qui a fait le travail. Le suffixe DNS `boreal.local` leur est aussi remis.

---

## Chapitre 8 — Joindre les machines au domaine

🎯 **Objectif** : faire de `FS1`, `WS1` et `WS2` des **membres** du domaine.

🧠 **Comprendre** : joindre un domaine crée un **compte d'ordinateur** dans l'annuaire et établit un **canal sécurisé** entre la machine et un contrôleur : à partir de là, la machine fait confiance au domaine pour authentifier ses utilisateurs.

🔧 **Manipuler**

{{step:jonction}}

`Test-ComputerSecureChannel` répond `True` : le canal est établi. `nltest /dsgetdc` demande « quel contrôleur dois-je utiliser ? ».

{{step:jonction-postes}}

Voici le point qui compte pour Lyon :

{{step:jonction-ws2}}

👀 **Lire la sortie** — deux commandes, deux réponses différentes, et c'est **normal** :
- `nltest /dsgetdc` fait un **nouveau calcul** : `WS2` est dans le sous-réseau 10.30.20.0/24, donc dans le site `LYON` (`Our Site Name`), et le **localisateur de contrôleur** (via les enregistrements SRV par site) désigne `DC2`, le contrôleur **de son site** ;
- `nltest /sc_query` montre le canal sécurisé **réellement en cours** : il a été établi avec `DC1`, parce que c'est lui qu'on a nommé avec `-Server` lors de la jonction.

{{step:ordinateurs}}

Les ordinateurs sont tombés dans le conteneur par défaut `CN=Computers`, où aucune stratégie ne peut les cibler. On les range :

{{step:deplacer-ordinateurs}}

⚠️ **Piège** : laisser les ordinateurs dans `CN=Computers`. Une stratégie de groupe se lie à une **OU**, jamais à ce conteneur.

---

## Chapitre 9 — Le serveur de fichiers : partage **et** permissions NTFS

🎯 **Objectif** : donner aux comptables l'accès au dossier `Compta`, aux ressources humaines l'accès au dossier `RH`, et à personne d'autre.

🧠 **Comprendre** : l'accès à un partage passe par **deux filtres**, et le plus restrictif gagne :
1. les **permissions de partage** (qui peut se connecter au partage réseau) ;
2. les **permissions NTFS** (qui peut lire ou écrire dans le dossier lui-même).

Règle d'or : **donner les droits à des groupes** (`GG-Compta`), pas à des personnes.

🔧 **Manipuler** — les dossiers et les partages :

{{step:fichiers-role}}

Puis les permissions NTFS. `(OI)(CI)` fait **hériter** les droits aux fichiers et sous-dossiers ; `/inheritance:r` coupe l'héritage venu du dossier parent, pour qu'on n'ait **que** les droits qu'on a écrits :

{{step:ntfs-dossiers}}

🔧 **Tester comme un employé** — depuis `WS1`, Awa ouvre le partage de la comptabilité avec **son compte de domaine** :

{{step:acces-comptable}}

Elle lit le fichier et en écrit un nouveau : les deux filtres la laissent passer. René, des ressources humaines, n'est pas dans `GG-Compta` :

{{step:refus-rh-sur-compta}}

`System error 5` / `Access is denied` : son **mot de passe est bon** (l'authentification a réussi), mais il n'a **pas le droit** (l'autorisation refuse). C'est la différence entre « qui es-tu ? » et « qu'as-tu le droit de faire ? ».

{{step:acces-rh-sur-rh}}

⚠️ **Piège** : l'erreur `1219` (« connexions multiples… par le même utilisateur avec plusieurs noms »). Windows refuse deux connexions à un même serveur sous deux identités différentes : déconnecte la première (`net use Z: /delete`) avant d'ouvrir la seconde.

✅ **À retenir** : partage + NTFS, le plus restrictif gagne ; des groupes, jamais des personnes.

---

## Chapitre 10 — Une stratégie de groupe

🎯 **Objectif** : imposer un réglage à **tous les postes d'une OU** sans passer machine par machine.

🧠 **Comprendre** : une **stratégie de groupe** (GPO) est un ensemble de réglages stocké dans le domaine. On la **lie** à une OU ; les ordinateurs de cette OU l'appliquent à leur démarrage et périodiquement (`gpupdate /force` force l'application).

🔧 **Manipuler** — on crée la stratégie, on la lie à l'OU `Postes`, on y pose une valeur de registre :

{{step:gpo-creation}}

Sur `WS1` — un poste de l'OU `Postes` — on force l'application et on constate le résultat :

{{step:gpo-application}}

👀 **Lire la sortie** : `Postes-Securises` figure parmi les **objets de stratégie appliqués**, et la valeur `EnableSmartScreen` est arrivée dans le registre du poste : c'est la preuve que la stratégie a **réellement** modifié la machine. `USER SETTINGS … N/A` : aucune stratégie utilisateur n'est liée ; la session est celle d'un compte local de la machine.

---

## Chapitre 11 — Au quotidien

🎯 **Objectif** : les deux gestes que tu referas cent fois.

{{step:mot-de-passe-oublie}}

On réinitialise le mot de passe, on **désactive** puis on **réactive** un compte. Remarque `Enabled : False` puis `Enabled : True`. Un compte qu'on désactive n'est **pas supprimé** : c'est la bonne réponse à « il a quitté l'entreprise » (on garde l'historique, on coupe l'accès).

---

## Chapitre 12 — Une panne de réplication : constater, comprendre, réparer

🎯 **Objectif** : vivre la panne d'un administrateur de garde — « les modifications n'arrivent plus à Lyon » — et la résoudre avec méthode : **situation → diagnostic → réparation → vérification**.

🧠 **Mise en situation** : on désactive la réplication entrante de `DC2` (comme le ferait un incident, ou une maintenance oubliée), puis on crée un compte sur `DC1`.

{{step:panne-replication}}

{{step:panne-creation}}

🔎 **Diagnostic** — plus de seize minutes plus tard, le compte est-il arrivé sur `DC2` ? Et que dit la mémoire des échecs de `DC2` ?

{{step:panne-constat}}

👀 **Lire la sortie** : le compte **n'est pas** là, et `repadmin /failcache` nomme le partenaire fautif (`DC1`), le nombre d'échecs et l'**erreur exacte** : `The destination server is currently rejecting replication requests.` Le diagnostic est immédiat : ce n'est ni le réseau ni le DNS, c'est une **option** posée sur `DC2`.

🔧 **Réparation** — on retire l'option puis on demande à `DC1` de pousser :

{{step:reparation-replication}}

✅ **Vérification** :

{{step:reparation-constat}}

Le compte est arrivé. **Leçon** : devant une réplication en panne, on lit d'abord `repadmin /failcache` et `repadmin /showrepl` ; l'erreur dit presque toujours où chercher.

---

## Ce que ce simulateur fait — et ne fait pas — encore

Pour que tu saches où te fier à lui et où ouvrir une vraie machine :

- **Réplication** : le simulateur réplique **par notification de changement** (15 secondes dans un site, fréquence du lien entre sites). La topologie est calculée à la manière du KCC : dans un site les contrôleurs forment un anneau (chacun a deux voisins) et un changement est relayé de proche en proche ; entre sites, seul le contrôleur de tête de chaque site (le premier par nom) échange avec le site voisin relié par un lien, à la plus courte fréquence de ces liens (180 minutes sans lien défini). Les fenêtres horaires de réplication d'un lien de site ne sont pas appliquées. Ce qui est mesuré dans ce tutoriel : création et modification d'objets.
- **DNS** : les enregistrements de **localisation des contrôleurs** (A, SRV par site) et ceux que les postes inscrivent dynamiquement (`ws1`, `fs1`) sont portés par l'annuaire : un contrôleur qui les reçoit les écrit dans sa propre zone, après le même délai de réplication que le reste. Leurs suppressions sont propagées de la même façon.
- **Redémarrage** : la promotion et la jonction au domaine prennent effet **immédiatement** ; il n'y a pas de redémarrage à simuler.
- **Session interactive d'un utilisateur de domaine** : `net user /domain` répond sur un contrôleur de domaine, mais pas depuis un poste ou un serveur membre ; `net group /domain` fonctionne sur un contrôleur de domaine (liste, membres, création, suppression, ajout et retrait de membres), mais pas depuis un membre ; les textes viennent de la syntaxe publiée de la commande et de captures connues, la page officielle n'étant pas dans le dépôt. Depuis un membre, on utilise `Get-ADGroup` et `Get-ADGroupMember`. `runas /user:BOREAL\compte` depuis un membre vérifie l'existence du compte sur le domaine avec le compte machine ; un compte inconnu est refusé. Pour tester un compte de domaine depuis un poste, on ouvre un partage avec `net use … /user:BOREAL\compte motdepasse`, ce qui exerce la même authentification Kerberos.
- **Affichage** : `Get-ADDomain`, `Get-ADForest` et `Get-ADDomainController` affichent un sous-ensemble des propriétés d'une vraie machine.

## Aide-mémoire

| Je veux… | Commande |
|---|---|
| Voir le domaine, la forêt, les contrôleurs | `Get-ADDomain`, `Get-ADForest`, `Get-ADDomainController -Filter *` |
| Voir les rôles FSMO | `netdom query fsmo` |
| Diagnostiquer un contrôleur | `dcdiag` |
| Voir la réplication | `repadmin /showrepl`, `repadmin /replsummary`, `repadmin /failcache` |
| Forcer la réplication | `repadmin /syncall /AdeP` |
| Lister les contrôleurs et leur site | `nltest /dclist:boreal.local` |
| Savoir quel contrôleur un poste utiliserait | `nltest /dsgetdc:boreal.local` |
| Voir le canal sécurisé d'un membre | `nltest /sc_query:boreal.local`, `Test-ComputerSecureChannel` |
| Chercher dans l'annuaire | `Get-ADUser -Filter "Department -eq 'RH'" -SearchBase "OU=…"` |
| Voir qui a accès à un partage | `Get-SmbShareAccess -Name Compta` |
| Voir les droits NTFS | `icacls C:\Partages\Compta` |
| Appliquer les stratégies | `gpupdate /force`, `gpresult /r` |

## Vérifie-toi

1. Pourquoi un compte créé sur `DC1` n'apparaît-il pas tout de suite sur `DC2` ? Combien de temps faut-il attendre, et quel réglage commande cette durée ? *(Les deux contrôleurs sont dans des sites différents : la fréquence du lien de site, 15 minutes.)*
2. `nltest /dsgetdc` et `nltest /sc_query` donnent deux contrôleurs différents sur `WS2`. Qui a raison ? *(Les deux : le premier calcule le meilleur contrôleur maintenant, le second montre celui avec lequel le canal est établi.)*
3. René a le bon mot de passe mais reçoit `Access is denied` sur le partage de la comptabilité. Pourquoi ? *(L'authentification réussit, l'autorisation refuse : il n'est pas dans `GG-Compta`.)*
4. Pourquoi lier une stratégie à l'OU `Postes` plutôt qu'au conteneur `Computers` ? *(Une stratégie ne se lie qu'à une OU, un site ou le domaine.)*
