## L'autorité de certification des Moulins

Imaginez que vous arriviez pour la première fois au moulin d'Ancelin, un soir, sous la pluie. Vous sonnez. Une voix demande, de l'autre côté de la porte : « Qui est là ? »

Vous pouvez répondre « c'est moi », ce qui n'a jamais convaincu personne. Vous pouvez chuchoter le mot de passe de l'entreprise, celui que connaissent aussi le livreur, le stagiaire de l'été dernier et la cousine de Gaspard. Ou vous pouvez glisser votre **carte d'identité** sous la porte.

La personne derrière la porte ne vous connaît pas. Mais elle connaît la **mairie**. Elle sait à quoi ressemble une vraie carte, elle sait que la mairie ne les donne pas à n'importe qui, et cela lui suffit pour vous ouvrir.

Dans ce chapitre, nous allons ouvrir une mairie.

### Ce qu'il manquait à nos signatures

Vous savez déjà presque tout. Au chapitre 4, vous avez fabriqué des paires de clés : une **privée**, que l'on garde, et une **publique**, que l'on distribue. Vous avez signé avec la première et vérifié avec la seconde. Une signature prouve que son auteur possède la clé privée correspondante.

Il restait un trou, et `ECOUTE` s'y était glissé avec délices : quand une clé publique arrive par le réseau, **à qui est-elle ?** L'espion avait simplement donné la sienne en disant « je suis Brézac ». La signature était parfaite. Le nom était faux.

Nous avions bouché ce trou avec une clé pré-partagée. Et nous venons de voir, avec les nomades, pourquoi cela ne suffit plus.

Un **certificat** le bouche autrement. C'est un petit fichier qui contient trois choses :

1. un **nom** ;
2. une **clé publique** ;
3. la **signature d'un tiers**, qui déclare : « j'ai vérifié, cette clé est bien à ce nom ».

Ce tiers s'appelle une **autorité de certification**, en abrégé une **AC** (ou *CA*, pour *Certificate Authority*, le sigle que vous verrez dans toutes les commandes).

<figure><img src="figures/certificat.svg" alt="Chaque passerelle garde sa clé privée ; l'autorité signe son nom et sa clé publique, et tout le monde vérifie avec le certificat de l'autorité"/><figcaption>Chaque passerelle garde sa clé privée ; l'autorité signe son nom et sa clé publique, et tout le monde vérifie avec le certificat de l'autorité</figcaption></figure>

::: question
Je ne vois pas le gain. Avant, il fallait connaître la clé de chacun. Maintenant, il faut connaître celle de l'autorité. On a déplacé le problème !
:::

Exactement, et c'est tout l'intérêt. Avec trois moulins, un siège et deux nomades, les clés pré-partagées font jusqu'à quinze secrets, un par couple. Avec une autorité, chacun a **un** certificat, le sien, et connaît **un** certificat de référence, celui de l'autorité. Un nouveau moulin ouvre ? On lui fait un certificat, et personne d'autre n'a rien à changer.

Et surtout : le certificat de l'autorité est **public**. On peut le mettre sur le site Web, dans le casier, sur un panneau à l'entrée du village. Il ne sert qu'à vérifier, jamais à signer.

### La mairie s'installe à Tréval

Il faut une machine. Dans une grande entreprise, l'autorité racine vit sur un ordinateur **éteint**, dans un coffre, que l'on ne rallume que pour signer. Les Moulins ont un coffre, mais il contient la recette de 1902 et une bouteille de calvados. Nous prendrons `SRV-ERP`, au siège, et nous noterons quelque part que ce n'est pas idéal.

L'autorité a besoin d'un peu de paperasse, comme toute mairie :

{{step:ch17-atelier}}

`emis` recevra une copie de chaque certificat délivré ; `index.txt` sera le registre ; `serial` contient le prochain numéro de série, en hexadécimal ; et `crlnumber` servira au prochain chapitre. Le `700` sur le dossier signifie que personne d'autre que `root` n'y entre.

Vient la clé privée. C'est **l'objet le plus précieux de tout ce livre** :

{{step:ch17-cle}}

4 096 bits, au lieu des 2 048 que nous donnerons aux passerelles : l'autorité vivra dix ans, on lui donne une marge.

::: warning
Celui qui copie `ca.key` peut fabriquer un certificat au nom de n'importe qui, et tous vos équipements le croiront. Dans la vraie vie, protégez-la par une phrase secrète (ajoutez `-aes256` à la commande, `openssl` vous la demandera à chaque signature), sauvegardez-la hors ligne, et ne la laissez jamais traîner sur un serveur qui fait aussi autre chose. Oui, c'est exactement ce que nous sommes en train de faire. Faites ce que je dis…
:::

Qui signe le certificat de l'autorité ? Personne n'est au-dessus d'elle. Elle le signe donc **elle-même** :

{{step:ch17-racine}}

`-x509` demande un certificat et non une demande, `-new` avec `-key` utilise notre clé, et `-subj` donne le nom, écrit dans le vieux style des annuaires : `C` pour le pays, `O` pour l'organisation, `CN` (*common name*) pour le nom usuel. Lisons le résultat :

{{step:ch17-racine-lire}}

- `subject` et `issuer`, le titulaire et l'émetteur, sont **identiques** : un certificat auto-signé ;
- `CA:TRUE` : ce certificat a le droit d'en signer d'autres ;
- dix ans de validité.

::: question
Mais alors, n'importe qui peut fabriquer un certificat auto-signé qui dit « je suis l'autorité des Moulins » ?
:::

Oui ! Et nous le ferons tout à l'heure. Un certificat racine ne **prouve** rien par lui-même. On lui fait confiance parce qu'on l'a reçu par un chemin sûr, une bonne fois pour toutes. C'est le seul moment de l'histoire où la confiance ne vient pas des mathématiques, mais d'un être humain qui regarde ce qu'il fait. Gardez cette phrase, elle vaut pour tout le chapitre.

### Le règlement intérieur

On pourrait signer à la main, option par option. Mais une mairie qui improvise finit par délivrer un permis de conduire à un chien. `openssl ca` sait suivre un règlement écrit :

{{step:ch17-reglement}}

Prenez le temps de le lire, ces trente lignes sont une politique de sécurité en miniature.

- `[ moulins ]` dit où sont rangées les choses, et pour combien de temps on signe : **825 jours**, un peu plus de deux ans.
- `copy_extensions = copy` : si une demande contient des informations supplémentaires, on les recopie. Pratique, mais cela veut dire qu'il faut **lire** la demande avant de signer. `openssl` ne lira pas à votre place.
- `[ politique ]` : ce que l'on exige du nom. `match` : l'organisation doit être la même que celle de l'autorité. Un certificat pour « La Boulangerie d'en face » sera refusé. `supplied` : il doit y avoir un `commonName`.
- `[ passerelle ]` : ce que l'on écrit dans chaque certificat délivré, quoi que dise la demande.

Cette dernière section mérite une loupe :

| Extension | Ce qu'elle dit |
|---|---|
| `CA:FALSE` | cette carte d'identité ne permet pas d'ouvrir une mairie |
| `keyUsage: digitalSignature` | la clé sert à signer, donc à s'authentifier |
| `extendedKeyUsage: serverAuth` | son titulaire a le droit de jouer le rôle du serveur ; Windows y tiendra beaucoup au chapitre 19 |
| `crlDistributionPoints` | l'adresse où consulter la liste des cartes annulées ; le chapitre 18 l'ouvrira |

`critical` signifie « si vous ne comprenez pas cette extension, refusez le certificat ».

### La première demande : le FortiGate

Voici la règle d'or, celle que l'on oublie quand on est pressé : **la clé privée ne voyage jamais**. Ce n'est pas l'autorité qui fabrique les clés et les distribue. Chaque équipement fabrique la sienne, la garde, et n'envoie qu'une **demande de signature**, une *CSR* (*Certificate Signing Request*) : son nom, sa clé publique, et une signature qui prouve qu'il possède bien la clé privée correspondante.

Les pare-feux adorent échanger des fichiers par TFTP, un protocole antique, sans mot de passe et sans chiffrement. Pour une demande de signature, cela n'a aucune importance : elle ne contient rien de secret. Installons un petit guichet sur `SRV-ERP`, avec le certificat racine en libre-service :

{{step:ch17-guichet}}

Le FortiGate fabrique sa paire de clés et dépose sa demande :

{{step:ch17-fgt-demande}}

Dans l'ordre : le nom de l'objet (`FGT-VPN`), 2 048 bits, puis le **CN**, et enfin le pays, la région, la ville, l'organisation et le service.

::: question
Pourquoi mettre une adresse IP comme nom usuel ? « FortiGate de Tréval », c'était plus joli.
:::

Parce que le correspondant va comparer. Quand Kermaric appelle `203.0.113.2` et reçoit un certificat, il a besoin de savoir que ce certificat est bien celui de **la machine qu'il voulait appeler**, et pas celui d'un autre équipement des Moulins, tout aussi valable. Le nom doit donc être quelque chose qu'il connaît d'avance : ici, l'adresse. Avec un DNS public, on utiliserait `vpn.moulins.example`, et ce serait mieux : une adresse IP change plus souvent qu'un nom.

L'autorité examine la demande :

{{step:ch17-fgt-demande-lire}}

`self-signature verify OK` : la demande est signée avec la clé privée qui correspond à la clé publique qu'elle contient. Le nom est correct. On signe :

{{step:ch17-fgt-signer}}

`-batch` évite les questions de confirmation, `-notext` évite de recopier tout le contenu en clair au début du fichier. Et voici la carte d'identité toute fraîche :

{{step:ch17-fgt-lire}}

Comparez avec la racine : l'émetteur (`issuer`) n'est plus le titulaire. Le numéro de série est `1000`, et toutes les extensions du règlement sont là. Le registre s'est rempli tout seul :

{{step:ch17-registre}}

`V` pour *valid*, puis la date d'expiration, le numéro, et le nom. Un registre bien tenu est ce qui distingue une autorité d'un tas de fichiers : le jour où l'on vous demandera « combien de certificats sont en circulation, et à qui ? », la réponse sera une commande.

Vérifions, comme le fera n'importe quel correspondant :

{{step:ch17-verifier}}

Il ne reste qu'à rapporter les deux fichiers au FortiGate. Le certificat de l'autorité d'abord, le sien ensuite :

{{step:ch17-fgt-importer}}

{{step:ch17-fgt-vue}}

Le FortiGate a rangé l'autorité sous le nom `CA_Cert_1`. Retenez-le, nous en aurons besoin pour dire « je n'accepte que les certificats signés par celle-ci ». Son propre certificat a rejoint la clé privée qui l'attendait sous le nom `FGT-VPN`.

### La deuxième demande : le routeur de Kermaric

Kermaric n'a pas de serveur TFTP, et `SRV-ERP` est à l'autre bout de la Bretagne. Ce n'est pas grave : une demande de signature est du texte. Nous allons la faire voyager comme la plupart des secrets de l'humanité : par **copier-coller**.

Chez Cisco, tout commence par une paire de clés, et une clé a besoin d'un nom de domaine :

{{step:ch17-cisco-cle}}

Vient ensuite un objet nouveau, le **point de confiance**, *trustpoint*. Il regroupe tout ce que le routeur sait d'une autorité : comment la joindre, quel nom lui donner, quelle clé utiliser, et comment vérifier les révocations.

{{step:ch17-cisco-confiance}}

`enrollment terminal` veut dire « par copier-coller ». Avec `revocation-check crl`, nous promettons de consulter la liste des cartes annulées avant de faire confiance à quelqu'un ; notez-le, cette promesse va compter.

Premier copier-coller : le certificat de l'**autorité**. On l'affiche au siège :

{{step:ch17-racine-pem}}

Ce format s'appelle **PEM** : du binaire traduit en lettres, entre deux lignes de tirets. On sélectionne tout, tirets compris, et on colle dans le routeur, en terminant par `quit` :

{{step:ch17-cisco-ca}}

Le routeur a affiché deux **empreintes**, et il a accepté.

Arrêtez-vous une seconde. Vous venez de vivre **le** moment délicat, celui où la confiance vient d'un être humain. Si quelqu'un avait remplacé le texte dans votre presse-papiers, dans le courriel ou sur la clé USB, le routeur ferait désormais confiance à une fausse mairie. La parade tient en un coup de téléphone : la personne qui est au siège lit l'empreinte de l'original, et vous comparez.

{{step:ch17-empreinte}}

Ce sont les mêmes chiffres, seule la ponctuation change. Vous pouvez raccrocher.

Deuxième copier-coller, dans l'autre sens : la demande du routeur.

{{step:ch17-cisco-demande}}

Le routeur pose ses questions d'abord : numéro de série, adresse IP dans le nom ? Non : le nom choisi au point de confiance suffit. Afficher la demande ? Oui, c'est elle que l'on copie.

L'autorité la reçoit, la signe, et affiche le résultat :

{{step:ch17-cisco-signer}}

Troisième et dernier voyage, le certificat rentre à la maison :

{{step:ch17-cisco-importer}}

::: info
Si vous collez le certificat d'un autre, le routeur s'en aperçoit tout de suite : la clé publique ne correspond pas à la clé privée qu'il a gardée. Essayez avec celui du FortiGate, si vous êtes d'humeur taquine.
:::

Le portefeuille de Kermaric, au complet :

{{step:ch17-cisco-vue}}

Deux certificats : le sien, et celui de l'autorité, que nous avons coupé pour ne pas remplir la page. Remarquez l'adresse sous `CRL Distribution Points` : elle vient de notre règlement, et le routeur s'en servira.

### Ce que l'espion peut faire, et ce qu'il ne peut pas

Il est temps d'éprouver notre mairie. Pour cela, tout le monde doit avoir accès au certificat racine, y compris l'espion : il est public, assumons-le. Nous le poserons dans le casier. `SRV-ERP` n'a pas encore le droit de sortir vers Internet ; donnons-lui le strict nécessaire, un seul serveur et trois services :

{{step:ch17-sortie}}

{{step:ch17-publier-racine}}

Passons du côté obscur. L'espion veut se faire passer pour le FortiGate. Première idée : fabriquer un certificat au même nom, `203.0.113.2`, et le signer lui-même.

{{step:ch17-faux-direct}}

`self-signed certificate`. Il a fabriqué une carte d'identité au feutre, avec « signé : moi ». Personne n'en veut.

Il est tenace. Deuxième idée : fabriquer une **fausse mairie**, avec exactement le même nom que la vraie, et lui faire signer le certificat.

{{step:ch17-faux-ca}}

Regardez la ligne `issuer` : lettre pour lettre, le nom de notre autorité. Un être humain s'y tromperait. Mais la vérification ne compare pas des noms, elle vérifie une **signature** avec la clé publique de la vraie autorité : `certificate signature failure`. Raté.

Que lui reste-t-il ?

- Il peut **copier** le vrai certificat du FortiGate, qui n'est pas secret : le FortiGate le montre à tous ceux qui l'appellent. Mais il n'a pas la **clé privée**, et IKE lui demandera de signer quelque chose avec. Montrer la carte ne suffit pas, il faut que la photo vous ressemble.
- Il peut **voler** la clé privée du FortiGate. Là, oui, il devient le FortiGate, jusqu'à ce que l'on annule la carte.
- Il peut voler `ca.key`. Là, c'est la fin du film.
- Ou il peut **demander poliment** un certificat à quelqu'un qui signe sans regarder. C'est de loin la méthode la plus employée, et c'est le sujet de l'exercice.

::: warning
Un certificat prouve une seule chose : « l'autorité affirme que cette clé est à ce nom ». Il ne dit pas que le titulaire est honnête, ni que sa machine est saine, ni qu'il a le droit d'entrer chez vous. Le certificat de Kermaric et celui de Brézac seront tous les deux parfaitement valables ; à vous de vérifier que c'est bien Kermaric qui se présente à la porte de Kermaric. L'**identité** d'abord, l'**autorisation** ensuite.
:::

### Une carte d'identité se périme

Un dernier détail, qui a cassé plus de tunnels que tous les espions réunis :

{{step:ch17-duree}}

`-checkend` demande « sera-t-il encore valable dans tant de secondes ? », ici un an. C'est une commande à mettre dans votre supervision **aujourd'hui**, pas le jour où le tunnel tombera, un samedi, parce que deux ans et trois mois ont passé et que plus personne ne se souvient de ce fichier.

Et puisque l'on compare des dates, il faut une **horloge**. Un routeur qui sort d'une panne de courant et se croit en 1993 refusera tous vos certificats, avec un message du genre *not yet valid*. Des certificats sans NTP, c'est un rendez-vous sans montre.

### Exercez-vous

Brézac veut aussi son certificat. Il y a deux demandes dans le casier ce matin. La première a été déposée par Gaspard, depuis une machine de secours « au cas où ». Tapez-la sans la commenter :

{{step:ch17-exo-gaspard}}

La seconde vient de la passerelle de Brézac elle-même. Ses fichiers iront dans `/etc/ipsec.d`, où strongSwan les cherchera :

{{step:ch17-exo-brezac}}

### Exercice : deux demandes pour un nom

1. Au siège, récupérez les deux demandes et examinez-les. Laquelle est la bonne ?
2. Comment en être certain, avec un téléphone pour seul outil ?
3. Signez la bonne, publiez le certificat, installez-le à Brézac avec celui de l'autorité.
4. Gaspard proteste : « Mais la mienne était signée aussi, `verify OK` ! » Expliquez-lui.
5. La demande de Brézac contient un nom de plus que celles du FortiGate et du routeur. Lequel, et qui l'a laissé passer ?

#### Correction

**1.** Regardons :

{{step:ch17-exo-lire}}

Même nom, même organisation, et deux signatures correctes. Rien, absolument rien, ne permet de choisir. Si vous avez répondu « la deuxième, parce que je viens de lire l'énoncé », vous avez triché, mais avec élégance.

**2.** Ce qui distingue les deux demandes, c'est leur **clé publique**. On appelle donc la personne qui est à Brézac, devant la machine, et on lui demande l'empreinte de **sa** clé :

{{step:ch17-exo-telephone}}

Puis on calcule celle des deux demandes :

{{step:ch17-exo-empreintes}}

La deuxième est la bonne. C'est la même manœuvre que pour le certificat racine : une empreinte, lue à voix haute par quelqu'un dont vous reconnaissez la voix.

**3.** On jette la première, on signe la seconde :

{{step:ch17-exo-signer}}

{{step:ch17-exo-installer}}

Remarquez que Brézac a, lui aussi, comparé l'empreinte de la racine avant de s'en servir. Le casier est un serveur FTP en clair, l'espion y a ses habitudes ; tout ce qui en sort se vérifie.

**4.** `verify OK` prouve que l'auteur de la demande possède la clé privée qui va avec. Gaspard possède bien la sienne ! Mais cela ne prouve pas qu'il **est** la passerelle de Brézac. La signature d'une demande répond à « as-tu la clé ? », jamais à « es-tu bien celui que tu dis ? ». Cette deuxième question, c'est le travail de l'autorité, autrement dit le vôtre. Si vous aviez signé la première, une clé privée capable de se faire passer pour Brézac dormirait en ce moment sur une machine que personne ne surveille.

**5.** `subjectAltName`, le **nom alternatif du sujet**, avec l'adresse `203.0.113.18`. C'est l'endroit moderne où écrire les adresses et les noms DNS d'une machine ; les clients récents ignorent parfois le CN et ne regardent que lui. S'il se retrouve dans le certificat final, c'est grâce à `copy_extensions = copy` dans notre règlement. Et c'est la raison pour laquelle on lit une demande en entier : quelqu'un aurait pu y glisser une adresse de trop.

::: summary
- Un **certificat** lie un **nom** à une **clé publique**, sous la signature d'une **autorité**.
- Chaque équipement fabrique sa clé privée et la garde. Seule voyage la **demande** (CSR), puis le certificat : rien de cela n'est secret.
- Le certificat **racine** est auto-signé : il faut comparer son **empreinte** par un autre chemin, une seule fois, avec soin.
- `ca.key` est le secret de tous les secrets. Hors ligne, sous phrase secrète, sauvegardée.
- `openssl ca -config` applique un règlement et tient un registre, `index.txt` : `V` valide, `R` révoqué, `E` expiré.
- Le nom (CN et `subjectAltName`) doit être celui que le correspondant **s'attend** à trouver.
- `verify OK` sur une demande prouve la possession de la clé, pas l'identité du demandeur. Avant de signer, on téléphone.
- Un certificat expire : surveillez-le avec `-checkend`, et gardez les horloges à l'heure.
:::

La mairie est ouverte, les cartes sont distribuées, et aucun tunnel ne s'en sert encore. Au prochain chapitre, nous retirons la première clé pré-partagée des Moulins. Et nous annulerons une carte, pour voir qui s'en aperçoit.
