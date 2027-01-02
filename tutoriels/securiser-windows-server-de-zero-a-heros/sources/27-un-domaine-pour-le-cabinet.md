# Partie 7 : Un annuaire pour tout le monde {.part}

::: part-intro
Jusqu'ici, nous avons soigné **un** serveur. Mais un cabinet, c'est aussi des postes, et chacun vit sa vie dans son coin : ses comptes, ses mots de passe, ses réglages. Dans cette partie, nous allons leur donner un cerveau commun, **Active Directory**. Nous créerons un domaine, nous y ferons entrer les machines et les gens, nous distribuerons des réglages à tous les postes d'un seul geste, et nous réglerons enfin son compte à `Arpege2020`.

Laboratoire de départ : `labs/26-fin-de-la-partie-6.json`.
:::

## Un domaine pour le cabinet

8 h 30. Marie a oublié le mot de passe de son poste. Vous le changez. À 8 h 35, elle rappelle : son poste s'ouvre, mais le partage `Compta` refuse ce nouveau mot de passe. Bien sûr : vous aviez changé celui **du poste**, et le serveur, lui, n'en sait rien. Pour les machines, il y a deux Marie, une sur chacune, qui n'ont rien en commun.

Avec trois machines, on en rit. Avec trente, on démissionne.

### Le problème des machines solitaires

Regardons comment vit le poste de la comptabilité :

{{step:ch27-poste}}

`WORKGROUP`, le « groupe de travail », est un bien grand mot : c'est juste le nom que porte une machine Windows qui n'appartient à personne. Et voyez cette liste de comptes : `alice`, `bob`, `carl`, `dave`… Personne ne porte ces prénoms au cabinet. Ce poste a été préparé par quelqu'un, pour quelqu'un d'autre, et personne n'est jamais venu voir.

Chaque machine a **sa** base de comptes, la SAM du chapitre 5. Cela a trois conséquences :

- pour **embaucher** quelqu'un, il faut créer son compte sur chaque machine ;
- pour s'en **séparer**, il faut penser à toutes les machines, et en oublier une suffit. Souvenez-vous de `stagiaire` ;
- pour **changer un réglage**, il faut passer partout.

### L'annuaire, le domaine et son contrôleur

La solution existe depuis longtemps. On installe un serveur qui tient **la** liste des utilisateurs et des ordinateurs, et toutes les autres machines acceptent de lui faire confiance. Trois mots à distinguer :

| Mot | Ce que c'est | Au cabinet |
|-----|--------------|------------|
| **Active Directory** | l'annuaire : une base de données de comptes, de groupes et de machines | un seul, pour tous |
| **domaine** | l'ensemble des machines et des comptes décrits par cet annuaire | `arpege.lan`, ou `ARPEGE` en court |
| **contrôleur de domaine** | le serveur qui héberge l'annuaire et vérifie les mots de passe | `SRV-DOMAINE` |

Une analogie : dans un immeuble sans gardien, chaque appartement a sa serrure et sa clé. Le domaine, c'est l'hôtel. La réception connaît tous les clients, fabrique les cartes, et les annule en une seconde. Chaque porte ne demande qu'une chose : « est-ce que la réception est d'accord ? »

::: question
Pourquoi ne pas installer l'annuaire sur `SRV-ARPEGE` ? Il est déjà là, et il est bien fermé.
:::

Justement parce qu'il sert à autre chose. Un contrôleur de domaine garde la clé de **toutes** les portes. Plus un serveur rend de services, plus il a de raisons d'être attaqué : partages de fichiers, bureau à distance, WSUS… Celui qui entrerait par l'une de ces portes-là aurait tout le domaine d'un coup. La règle est donc simple : **un contrôleur de domaine ne fait que cela**.

### Une machine neuve

Il nous faut un nouveau serveur. Dans le simulateur, posez un **Windows Server** sur le canevas, appelez-le `SRV-DOMAINE`, et câblez son `eth0` sur le port `FastEthernet0/4` de `SW-SERVEURS`. Ouvrez une console PowerShell : c'est un serveur sorti du carton.

Et que fait-on d'un serveur sorti du carton, depuis le chapitre 5 ? Le ménage. On retire les comptes d'exemple, on lui donne un nom, et un vrai mot de passe :

{{step:ch27-menage}}

Le mot de passe que j'ai tapé est `Une-boussole-sous-la-neige-7`. Prenez soin de celui-ci : dans quelques minutes, ce compte deviendra l'administrateur du domaine entier.

Ensuite, une adresse **fixe**. Un contrôleur dont l'adresse change, c'est une réception d'hôtel qui déménage la nuit :

{{step:ch27-adresse}}

Regardez bien la deuxième ligne : le serveur DNS de cette machine, c'est **elle-même**. Ce n'est pas une erreur, et nous allons comprendre pourquoi. Après le redémarrage, vérifions le nom et le réseau :

{{step:ch27-muet}}

Le nom est bon, mais le poste de la comptabilité reste injoignable. Un câble mal branché ? Lisez bien qui parle : ces réponses viennent de `192.168.20.1`, c'est-à-dire du routeur. C'est lui qui nous dit non. Souvenez-vous du chapitre 23 : il ne laisse passer entre les deux réseaux que ce que nous avons autorisé, et personne ne lui a parlé de ce nouveau serveur. Il fait exactement son travail, et c'est à nous de faire le nôtre.

Les postes parleront sans cesse à leur contrôleur, dans les deux sens et sur beaucoup de ports. Sur `R-ARPEGE`, nous ouvrons donc le passage vers **cette seule adresse**, avant les lignes qui interdisent. La console du routeur vous attend en mode utilisateur : `enable` demande le mot de passe choisi au chapitre 23.

{{step:ch27-routeur}}

Si une ligne `%SEC-6-IPACCESSLOGP` vous coupe la parole pendant que vous tapez, laissez-la dire : c'est le routeur qui tient son carnet, comme au chapitre 23.

Un numéro devant chaque ligne la glisse à la bonne place : `80` avant le refus numéro 100, `35` avant le refus numéro 40.

{{step:ch27-ping}}

::: question
« Tout ouvrir » vers le contrôleur, n'est-ce pas contraire à tout ce que nous avons appris ?
:::

Ce le serait si nous nous arrêtions là. Le tri fin, port par port, se fera sur le serveur lui-même, à la fin de ce chapitre. Et Internet reste dehors : ces deux lignes ne concernent que les bureaux.

### Créer le domaine

L'annuaire est un **rôle** de Windows Server : une fonction livrée avec le système, mais pas installée d'office.

{{step:ch27-role}}

Cette commande apporte les programmes, rien de plus. Le serveur a désormais tout ce qu'il faut pour devenir contrôleur, il ne l'est pas encore. L'étape suivante s'appelle la **promotion** :

{{step:ch27-foret}}

Détaillons :

- `-DomainName arpege.lan` : le nom complet du domaine. On choisit un nom qui n'existe pas sur Internet, ou un sous-domaine d'un nom que l'on possède ;
- `-DomainNetbiosName ARPEGE` : le nom court, celui que l'on tapera devant les comptes, comme dans `ARPEGE\marie` ;
- `-SafeModeAdministratorPassword` : un mot de passe **de secours**, pour réparer l'annuaire le jour où il refusera de démarrer. Il ne sert jamais, sauf ce jour-là. Écrivez-le et rangez-le au coffre ;
- `Forest` : une **forêt** est un ensemble de domaines qui se font confiance. La nôtre n'a qu'un arbre, et cela suffit à la plupart des entreprises.

Le serveur redémarre tout seul. À la reconnexion, quelque chose a changé :

{{step:ch27-domaine}}

`whoami` ne répond plus `SRV-DOMAINE\Administrator`, mais `ARPEGE\Administrator`. Le compte local a été **absorbé** par l'annuaire. Il ouvre maintenant toutes les machines du domaine, y compris celles qui n'y sont pas encore.

Trois services travaillent ensemble :

| Service | Son métier |
|---------|------------|
| `NTDS` | la base de données de l'annuaire |
| `Kdc` | il délivre les tickets **Kerberos** : on en parle au prochain chapitre |
| `DNS` | il dit aux machines où trouver les deux autres |

### Pourquoi le DNS est au cœur de tout

Quand un poste démarre, il doit trouver son contrôleur de domaine. Il ne connaît pas son adresse ; il ne connaît que le nom du domaine. Alors il pose une question au DNS : « qui rend le service LDAP pour `arpege.lan` ? » **LDAP** est la langue dans laquelle on interroge un annuaire ; demander « qui parle LDAP ici ? », c'est demander « où est le contrôleur de domaine ? ».

{{step:ch27-srv}}

Un enregistrement **SRV** ne donne pas l'adresse d'une machine, mais celle d'un **service** : le nom du serveur et le port, ici 389. Le contrôleur a écrit cet enregistrement lui-même, dans son propre DNS.

::: warning
Neuf pannes de domaine sur dix sont des pannes de DNS. Un poste qui interroge le DNS de la box ou celui d'un fournisseur d'accès ne trouvera **jamais** `arpege.lan`, puisque ce nom n'existe que chez nous. Avant de chercher plus loin, vérifiez quel serveur DNS utilise la machine en panne.
:::

### Ranger avant de remplir

Une armoire vide se range en deux minutes, une armoire pleine jamais. Les tiroirs d'un annuaire s'appellent des **unités d'organisation** (OU) :

{{step:ch27-unites}}

Un tiroir `Cabinet`, et quatre dedans. La notation `OU=Postes,OU=Cabinet,DC=arpege,DC=lan` se lit de droite à gauche, comme une adresse postale : le pays, la ville, la rue. C'est le **nom distinctif** d'un objet. Il est unique dans l'annuaire.

Pourquoi séparer les postes, les serveurs et les gens ? Parce que nous appliquerons des réglages **par tiroir**, au chapitre 29. On range donc selon ce que l'on voudra régler ensemble, et non selon l'organigramme.

### Faire entrer les machines

Au tour du poste de la comptabilité. Deux gestes : lui indiquer le bon DNS, puis demander à entrer.

{{step:ch27-joindre-compta}}

Le mot de passe demandé est celui de `ARPEGE\Administrator` : n'entre pas qui veut. `-OUPath` range la machine directement dans son tiroir. Après le redémarrage :

{{step:ch27-membre}}

`Test-ComputerSecureChannel` répond `True` : le poste et le contrôleur partagent un secret, un mot de passe que **la machine** a reçu en entrant et qu'elle change toute seule. Eh oui, dans un domaine, les ordinateurs aussi ont un compte. `nltest /dsgetdc` montre quel contrôleur le poste a trouvé.

Même chose pour le poste d'administration :

{{step:ch27-joindre-admin}}

Et pour notre serveur de fichiers, dans un autre tiroir :

{{step:ch27-joindre-serveur}}

Faisons l'appel :

{{step:ch27-ordinateurs}}

Quatre machines, chacune à sa place. Le contrôleur s'est rangé tout seul dans `Domain Controllers`.

### Qui commande, maintenant ?

Entrer dans un domaine n'est pas anodin. Regardez les administrateurs du poste de Marie :

{{step:ch27-maitres}}

Un nouveau membre est apparu : `ARPEGE\Domain Admins`. Quiconque est dans ce groupe est administrateur de **toutes** les machines du domaine. C'est pratique : un seul compte pour tout administrer. C'est dangereux pour exactement la même raison.

::: warning
On n'ouvre **jamais** de session avec un compte de `Domain Admins` sur un poste de travail. Un poste lit des courriels et des clés USB ; s'il est piégé, le pirate ramasse ce qui traîne dans sa mémoire, y compris de quoi se faire passer pour vous. Un administrateur du domaine ne se connecte qu'au contrôleur.
:::

### Refermer la porte du contrôleur

Notre serveur sort du carton, et nous savons depuis le chapitre 15 ce que cela veut dire :

{{step:ch27-ports}}

Dix-neuf ports, et un pare-feu qui laisse tout entrer. Une partie de ces ports est la raison d'être du serveur :

| Port | Service | Qui en a besoin |
|------|---------|-----------------|
| 53 | DNS | toutes les machines du domaine |
| 88 | Kerberos | toutes |
| 135, et de 49152 à 65535 | RPC : le standard et ses postes intérieurs, du chapitre 15 | toutes |
| 389, 636 | LDAP, l'annuaire, en clair ou chiffré | toutes |
| 445 | SMB : les stratégies s'y téléchargent | toutes |
| 464 | changement de mot de passe | toutes |
| 3268, 3269 | catalogue global, l'annuaire de la forêt | toutes |
| 139 | SMB par NetBIOS, l'ancêtre du chapitre 15 | personne |
| 593 | RPC à travers HTTP, un héritage | personne au cabinet |
| 9389 | le service qui répond aux commandes `Get-ADUser`, `New-ADUser`… lancées à distance | personne : nous les tapons sur le contrôleur lui-même |
| 5985 | WinRM | personne : on administre ce serveur devant sa console |

Le spouleur d'impression a son port ici aussi : c'est le 49668. Un contrôleur de domaine n'imprime rien : appliquez-lui la méthode du chapitre 20 dès que le livre vous laisse souffler.

Appliquons la méthode du chapitre 16 : on autorise d'abord ce qui est nécessaire, depuis les deux réseaux du cabinet, et on bloque ensuite tout le reste.

Une précaution de plus. En devenant contrôleur, le serveur a reçu trois groupes de règles prédéfinies : `Active Directory Domain Services`, `Active Directory Web Services` et `Kerberos Key Distribution Center`. Elles ouvrent les ports du domaine à **n'importe quelle adresse**, donc aussi au pirate, et elles resteraient valables une fois le reste bloqué. Nous les désactivons, puisque nos deux règles les remplacent.

{{step:ch27-fermer}}

Le poste de Marie est-il toujours membre du domaine ?

{{step:ch27-toujours-membre}}

Oui, et il trouve `srv-arpege.arpege.lan` : en entrant dans le domaine, notre serveur a inscrit lui-même son nom dans le DNS. Et le pirate ?

{{step:ch27-pirate}}

Pas un port ne répond. La clé de toutes les portes est bien gardée.

### À vous de jouer

**Le réseau marche, le domaine non.** Marie ne peut plus ouvrir ce qui dépend du domaine. Un cousin du patron a « réglé Internet » sur `PC-COMPTA`, puis il a tout redémarré « pour que ça prenne ». Vous rejouez ses gestes, et vous faites deux essais :

{{step:ch27-exo-panne}}

Le contrôleur répond bien sur le port 389, et pourtant le poste jure que le domaine n'existe pas. Comment est-ce possible ? Trouvez le réglage fautif et corrigez-le.

### Correction

**Le réseau marche, le domaine non.** `Test-NetConnection` vers une **adresse** ne demande rien à personne : le chemin est bon, c'est tout ce qu'il prouve. `nltest` part d'un **nom**, et pour cela il interroge le DNS. Avec `/force`, il ne se contente pas de ce que Windows a retenu, il redemande. Mais à quel serveur ?

{{step:ch27-exo-dns}}

`192.168.10.1`, c'est le routeur. Le cousin a mis « la box », comme à la maison. Elle ne sait rien d'`arpege.lan`, puisque ce nom n'existe que chez nous. Avec l'adresse de `SRV-DOMAINE`, le poste retrouve son contrôleur dans la seconde.

L'erreur classique, devant cet écran, est de sortir le poste du domaine pour l'y faire rentrer. C'est long, il faut deux redémarrages, et cela échoue de toute façon : sans le bon DNS, il ne trouvera pas la porte d'entrée. Une autre erreur, plus discrète, consiste à ajouter la box en **second** serveur DNS « au cas où ». Le jour où le premier tarde à répondre, le poste se tourne vers la box, et la panne devient intermittente. Ce sont les pires.

::: summary
- Hors domaine, chaque machine a **ses** comptes. Un domaine les remplace par un annuaire commun, **Active Directory**, tenu par un **contrôleur de domaine**.
- Un contrôleur de domaine ne rend **aucun autre service**, et son adresse est fixe.
- `Install-WindowsFeature` apporte le rôle, `Install-ADDSForest` crée le domaine. Le mot de passe de restauration va au coffre.
- Les machines trouvent le contrôleur par le **DNS**, avec des enregistrements **SRV** : chaque membre doit interroger le DNS du domaine.
- Les **unités d'organisation** rangent les objets selon les réglages qu'on voudra leur donner.
- `Add-Computer -DomainName` fait entrer une machine ; `Test-ComputerSecureChannel` vérifie le lien.
- `Domain Admins` est administrateur **partout** : on ne s'en sert que sur le contrôleur.
- Le pare-feu du contrôleur n'ouvre ses ports qu'aux réseaux du cabinet.
:::
