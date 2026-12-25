## TP : le portable oublié dans le train

Lundi, 9 h 10. Le téléphone sonne avant même que le café ait fini de passer. C'est Yannick, d'une cabine, et sa voix n'est pas brillante.

« Voilà. J'ai pris le train de 7 h 12. Et mon portable est resté dedans. Il était allumé. Le tunnel était monté. »

Vous avez lu tout ce qu'il faut. À vous de jouer.

### Le sujet

Quatre demandes sur votre bureau, dans cet ordre. Les deux premières ne peuvent pas attendre.

> **1. Yannick.** « Fermez-moi ça. Mais Solène est en rendez-vous chez un client, ne la coupez pas, elle est en train de signer. »
>
> **2. Yannick, dix minutes plus tard.** « On m'a prêté un autre portable. Je peux travailler ? »
>
> **3. Solène, à midi.** « Le client m'a laissée sur son Wi-Fi. Il y a un informaticien qui me regarde bizarrement. Tu pourrais faire en sorte qu'il ne voie **rien** ? Même pas les sites où je vais ? »
>
> **4. La directrice, en fin de journée.** « Au fait, ce vieux casier FTP. On en a encore besoin ? »

Pour chacune, avant de toucher un clavier, écrivez sur une feuille :

- ce que vous allez faire, et **dans quel ordre** ;
- comment vous **prouverez** que c'est fait ;
- ce que vous vérifierez pour être sûr de n'avoir **rien cassé d'autre**.

Et deux questions de réflexion, à garder en tête :

- **a.** Faut-il révoquer un certificat ?
- **b.** Que trouve-t-on **d'autre** sur ce portable ?

::: info
Dans le laboratoire, `NOMADE-LNX` jouera trois rôles : le portable de Yannick, puis le même entre les mains du voleur, puis le portable prêté. Le mot de passe nous dira qui parle. `NOMADE-WIN` reste où il est : une box d'hôtel ou le Wi-Fi d'un client, pour Solène, c'est la même chose.
:::

Prenez votre temps. Une demi-heure, c'est très honorable. La correction commence à la page suivante, et elle ne s'enfuira pas.

### Correction de la demande 1 : mettre le voleur dehors

Qui est là ?

{{step:ch21-qui}}

Deux sessions. Celle de Yannick est `VPN-NOMADES_1`. **Le numéro compte** : `clear name VPN-NOMADES` tout court couperait aussi Solène, au moment de la signature.

Deux gestes, dans l'ordre du chapitre 19. Le compte :

{{step:ch21-fermer}}

Puis la session :

{{step:ch21-couper}}

Il ne reste que Solène. Et si l'on avait fait l'inverse ? Souvenez-vous de la dernière partie de `ipsec.conf` : `dpdaction=restart`. Le portable est réglé pour **rappeler tout seul**. Entre la coupure et la fermeture du compte, il serait revenu, avec le bon mot de passe.

La preuve, maintenant. Mettons-nous à la place de celui qui a ramassé le portable :

{{step:ch21-voleur}}

Plus de réseau, et plus d'entrée. Il a pourtant le bon mot de passe, écrit noir sur blanc dans `ipsec.secrets`. C'est le **compte** qui n'existe plus à ses yeux. Et Solène ?

{{step:ch21-solene}}

Elle signe. Reste à garder une trace, pour le rapport et pour la police :

{{step:ch21-journal}}

La seconde ligne est la bonne : `EAP authentication failed`, `eapuser="yannick"`, avec l'heure et l'adresse d'où l'on a essayé. (La première date de l'exercice du chapitre 20, la plage épuisée. Un journal n'oublie rien, c'est son métier.)

**Question a : faut-il révoquer un certificat ?** Non. Sur ce portable, il n'y a qu'**un** certificat, celui de l'autorité, et il est public. Yannick se présentait par mot de passe. S'il avait eu un certificat personnel, alors oui : on le révoquait, et l'on publiait la liste sur-le-champ, comme au chapitre 18.

**Question b : qu'y a-t-il d'autre ?** C'est la question que l'on oublie. La commande de la boulangerie, les courriels, l'historique du navigateur, des mots de passe enregistrés. Et le mot de passe du **casier FTP**, que Yannick a tapé dans une ligne de commande au premier chapitre. Il est dans l'historique du terminal. Patience, la directrice y pense déjà.

::: remember
Un portable perdu n'est pas une panne de VPN, c'est une **liste** : tout ce qu'il savait, il faut le considérer comme connu. Le VPN n'en est que la première ligne. La parade se pose avant le voyage : un disque **chiffré**, et une session qui se verrouille.
:::

### Correction de la demande 2 : remettre Yannick au travail

Rouvrir le compte avec le **même** mot de passe serait rouvrir la porte au voleur. On en choisit un neuf d'abord, on réactive ensuite :

{{step:ch21-nouveau-mot}}

Sur le portable prêté, la connexion est la même. Seul le secret change :

{{step:ch21-portable-prete}}

`ipsec rereadsecrets` fait relire le fichier sans redémarrer le service. Yannick travaille. Le portable du train, lui, a toujours l'ancien mot de passe, et il peut le garder en souvenir.

::: question
Combien de temps tout cela a-t-il pris ?
:::

Dix minutes, dont neuf au téléphone. Comparez avec ce que nous racontions à la fin du chapitre 16 : avec une clé partagée, il aurait fallu en changer **sur tous les portables**, le même matin. Voilà ce que l'on achète avec un compte par personne.

### Correction de la demande 3 : tout par Tréval

Que voit l'informaticien au regard bizarre ? Il est sur le chemin, comme l'était `ECOUTE`. Mettons-nous à sa place, et ignorons tout ce qui est déjà dans le tunnel :

{{step:ch21-ecoute-avant}}

{{step:ch21-avant}}

{{step:ch21-lecture-avant}}

Il voit tout le reste : à qui Solène parle, quand, et combien. C'est le prix du tunnel **partagé**. Elle demande le tunnel **complet**.

Il faut agir des deux côtés. À Tréval, d'abord : si tout arrive ici, il faut bien laisser ressortir vers Internet, en traduisant les adresses. `10.99.0.10` n'est pas plus connue du vaste monde que `10.10.0.20`.

{{step:ch21-sortie}}

`srcintf "VPN-NOMADES"`, `dstintf "wan1"`, et `nat enable`. Les nomades sortent maintenant sous l'adresse de Tréval. Remarquez `logtraffic all` : puisque c'est l'adresse du moulin qui apparaîtra chez les autres, mieux vaut savoir qui a fait quoi.

Sur le portable, on retire la fourche :

{{step:ch21-tout}}

Et l'on tend de nouveau l'oreille :

{{step:ch21-ecoute-apres}}

{{step:ch21-apres}}

{{step:ch21-lecture-apres}}

**Zéro.** Solène a fait un `ping`, puis visité un site, et l'informaticien n'a capturé **aucun** paquet en dehors du tunnel. Le travail marche toujours, évidemment :

{{step:ch21-commandes}}

::: warning
« Rien » a tout de même deux limites. L'informaticien voit encore **qu'il y a** un tunnel, vers `203.0.113.2`, et combien d'octets y passent. Et la confidentialité s'arrête à Tréval : entre le moulin et le site visité, le trafic circule comme d'habitude. Un tunnel complet ne rend pas invisible, il **déplace** l'endroit d'où l'on part. Voilà d'ailleurs exactement ce que vendent les « VPN » de la publicité à la télévision.
:::

::: question
On le laisse comme ça pour toujours ?
:::

À discuter. Tout le trafic de Solène occupe désormais la ligne de Tréval, deux fois : une fois à l'aller, une fois au retour. Pour deux personnes, c'est invisible. Pour deux cents, en visioconférence, c'est une panne. Beaucoup d'entreprises gardent le partagé par défaut, et réservent le complet aux réseaux hostiles.

### Correction de la demande 4 : fermer le casier

« On en a encore besoin ? » Faisons le compte. Les commandes passent par le tunnel. Les moulins se parlent entre eux. Reste une seule chose publiée sur cette machine et utile à d'autres : la **liste de révocation**, que Kermaric et le FortiGate viennent lire en HTTP. Elle n'a rien de secret, et elle n'a rien à voir avec le FTP.

On regarde avant de jeter, on vide, on verrouille le compte, et l'on arrête le service :

{{step:ch21-casier}}

Prenez une seconde pour lire la première liste. La recette de 1902 est encore là. Depuis **le premier chapitre**, elle attendait dans un casier dont l'espion connaissait le mot de passe. Vous n'y pensiez plus ? Personne n'y pensait plus. C'est bien le problème des casiers.

`ss -lnt` montre les portes encore ouvertes : plus de `:21`. Le port 80 est là, pour la liste. Une dernière visite de l'espion :

{{step:ch21-espion}}

`casier ferme`. Et la liste de révocation se lit toujours : `200 OK`.

::: warning
Une machine que l'on vide n'est pas une machine que l'on oublie. Il reste ici un accès d'administration sur le port 22, et un port 1521 dont personne ne se souvient. Notez-les : la partie suivante aime beaucoup les choses oubliées.
:::

### Votre note de fin de journée

Un bon travail se termine par quelques lignes que l'on peut relire dans six mois. Les vôtres pourraient ressembler à ceci :

> **Lundi.** Portable de Yannick perdu dans le train de 7 h 12, tunnel monté. Compte désactivé **puis** session coupée à 9 h 15. Une tentative de reconnexion refusée ensuite (journal en pièce jointe). Aucune interruption pour Solène.
>
> **Remis en service** à 9 h 40 sur un portable prêté, mot de passe neuf. Aucun certificat à révoquer.
>
> **Changé.** Solène passe tout son trafic par Tréval (politique 62). À revoir si l'équipe s'agrandit.
>
> **Supprimé.** Le casier FTP, son contenu et son compte. Seule la liste de révocation reste publiée, en HTTP.
>
> **À faire.** Chiffrer le disque de tous les portables. Changer les mots de passe que Yannick avait enregistrés.

### Si vous aviez dû noter votre copie

| Ce que l'on attendait | Points |
|---|---|
| Désactiver le compte **avant** de couper la session | 4 |
| Couper **une** session, et vérifier que Solène n'a rien senti | 3 |
| Prouver l'éviction, côté portable et côté journal | 3 |
| Ne **pas** révoquer de certificat, et savoir pourquoi | 2 |
| Changer le mot de passe avant de rouvrir le compte | 2 |
| Tunnel complet : les **deux** côtés, NAT compris, et la capture à zéro | 4 |
| Fermer le casier **sans** emporter la liste de révocation | 2 |

Plus de quinze ? Vous savez administrer un accès distant. Moins de dix ? Relisez l'exercice du chapitre 19 : tout le TP tient dans ses deux gestes.

::: summary
- Portable perdu : le **compte** d'abord, la **session** ensuite, la preuve enfin. Et une seule session, la bonne.
- Un compte par personne se ferme en dix secondes. Une clé partagée se change sur tous les portables.
- On ne révoque un certificat que s'il y avait une **clé privée** à voler.
- Rouvrir un accès, c'est avec un mot de passe **neuf**.
- **Tunnel complet** : une route côté client, une politique avec NAT côté passerelle. Il cache la destination au voisin, pas à tout le monde.
- Ce que l'on remplace, on le **ferme**. Un vieux service oublié garde ses vieux secrets.
:::

La partie s'achève. Nos deux commerciaux travaillent de n'importe où, chacun sous son nom, et le casier du premier chapitre a enfin fermé. Tout marche. C'est donc le moment idéal pour tout casser : la partie suivante commence.
