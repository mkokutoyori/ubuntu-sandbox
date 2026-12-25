## Et maintenant ?

Au premier chapitre, une recette de farine voyageait en clair sur Internet, et quelqu'un la lisait. Vous l'avez lue vous-même, en écoutant au bon endroit. C'était un peu gênant, et c'était fait pour.

Regardez le chemin parcouru. Vous savez ce que deux passerelles se disent, dans quel ordre, et pourquoi. Vous savez monter un tunnel entre des équipements qui n'ont ni la même marque, ni la même langue, ni la même idée de ce qu'est une politique. Vous savez faire entrer des gens depuis un hôtel. Et quand on vous dit « le VPN est tombé », vous n'ouvrez plus la configuration en tremblant : vous posez cinq questions.

Beaucoup de gens configurent des VPN en recopiant une page trouvée en ligne, et en priant. Vous, vous sauriez dire ce que la page a oublié.

### Les dix règles à garder

S'il ne devait rester qu'une feuille de ce livre, collez celle-ci près de votre écran.

1. **IKEv2 partout.** IKEv1 seulement pour l'éteindre.
2. **Une recette courte**, la même des deux côtés : AES-256, SHA-256 ou GCM, groupe 19, PFS. Pas de « au cas où ».
3. **Une clé par tunnel**, tirée au sort. Et dès qu'il y a du monde, des certificats.
4. Un tunnel, c'est **toujours deux côtés**. On écrit l'un en regardant l'autre.
5. **UDP 500, UDP 4500, protocole 50.** Le troisième est celui que l'on oublie.
6. Avant de réparer, on **pose les cinq questions**, dans l'ordre, et l'on s'arrête au premier « non ».
7. Un **compteur** ne ment pas, à condition de le lire deux fois, et des deux côtés.
8. Petit oui, gros non : c'est la **taille**.
9. Un filtre se teste **à l'envers** : montrez que le mauvais ne passe pas.
10. Un tunnel a un **responsable** et une **date de fin**. Sinon, c'est un trou avec un joli nom.

### Ce que le laboratoire ne vous a pas montré

Il faut être honnête avec vous. Un simulateur est un excellent professeur et un piètre menteur. Voici où la réalité vous attend.

**Le temps.** Ici, un tunnel se monte en un clin d'œil et un `ping` répond en quelques microsecondes. En vrai, il y a trente millisecondes entre deux villes, des liaisons saturées, et des pannes qui ne durent que de 14 h 10 à 14 h 12.

**Les versions.** Une commande change de nom d'une version à l'autre. Les pages de ce livre vous donnent l'idée ; la documentation de **votre** version donne la lettre. Prenez l'habitude de vérifier.

**La charge.** Chiffrer coûte. Les vraies passerelles ont des puces dédiées et des limites, écrites en petits caractères dans leur fiche technique. Demandez toujours le débit **IPsec**, jamais le débit tout court.

**Les opérateurs.** Certains bloquent le protocole 50, d'autres coupent une correspondance NAT au bout de trente secondes. Vous connaissez les parades, NAT-T et ses battements de cœur. Le plus dur sera de prouver que c'est chez eux.

**La peur.** Une vraie panne arrive avec un directeur debout derrière votre chaise. C'est pour ce jour-là que l'on s'entraîne à froid.

### Pour aller plus loin

Il reste de grands territoires que nous n'avons pas traversés. En voici la carte.

| Le sujet | En un mot | Quand y penser |
|---|---|---|
| **DMVPN**, **ADVPN** | les tunnels entre succursales se montent tout seuls, à la demande | dix sites et plus |
| **Le routage dynamique dans le tunnel** | OSPF ou BGP remplacent les routes écrites à la main | dès qu'il y a deux chemins |
| **La haute disponibilité** | deux passerelles jumelles, et des tunnels qui survivent à la mort de l'une | quand une heure de coupure coûte cher |
| **Le SD-WAN** | on choisit le chemin selon l'application et la qualité mesurée | deux accès Internet par site |
| **WireGuard** | un autre protocole de VPN, volontairement minuscule | entre machines que vous maîtrisez des deux côtés |
| **L'après-quantique** | mêler à IKEv2 des échanges de clés d'un nouveau genre | pour des secrets à garder vingt ans |

Un mot sur le dernier. Les ordinateurs quantiques capables de casser Diffie-Hellman n'existent pas aujourd'hui. Mais rien n'empêche quelqu'un d'**enregistrer** votre trafic maintenant et d'attendre. Pour des bons de commande de farine, dormez tranquille. Pour des dossiers médicaux, la question mérite d'être posée. IKEv2 a déjà prévu la place : la RFC 9370 décrit comment ajouter plusieurs échanges de clés à une même négociation.

### Entretenir ses réflexes

Ce que l'on ne pratique pas s'efface. Trois habitudes suffisent :

- **cassez**. Reprenez `04-fin-partie-4.json`, demandez à un collègue de modifier une ligne, une seule, n'importe où. Chronomètre en main. Puis échangez les rôles ;
- **lisez les journaux d'un tunnel qui va bien**, une fois par mois. Le jour de la panne, vous reconnaîtrez ce qui n'y était pas ;
- **ouvrez les textes**. La RFC 7296, celle d'IKEv2, vous aurait semblé écrite dans une langue étrangère il y a vingt-huit chapitres. Rouvrez-la, vous y croiserez de vieilles connaissances.

::: question
Et les Moulins, que deviennent-ils ?
:::

Ils tournent, merci. L'assureur a reçu son rapport, et l'a trouvé « d'une clarté inhabituelle ». La ronde passe chaque matin. Kermaric a cessé de dire que c'est le VPN, sauf le lundi.

Gaspard, lui, a demandé à lire ce livre. En entier. Hier, il est venu vous voir avec une feuille à quatre colonnes et un air très sérieux :

— Je voudrais changer quelque chose sur Tréval. Demain, à 9 heures. J'ai fait la sauvegarde, et j'ai écrit comment revenir en arrière. Vous relisez ?

Vous avez relu. Il n'y avait rien à corriger.

Quelque part, entre deux moulins, la recette de 1902 est repassée sur le câble. Quelqu'un écoutait peut-être. Il a vu du protocole 50, un numéro de séquence, et du bruit.

Bonne route, et que vos tunnels soient ennuyeux.
