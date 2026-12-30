# Partie 8 : Faire vivre une PKI {.part}

::: part-intro
Tout marche. C'est le moment le plus dangereux. Une PKI ne meurt presque jamais d'une attaque : elle meurt un dimanche matin, d'une date que tout le monde avait oubliée. Dans cette dernière partie, nous comptons ce que nous avons, nous confions le renouvellement à un robot, nous mettons les clés à l'abri, et nous regardons comment de vraies autorités sont tombées. Puis Blanche vous appellera une dernière fois.
:::

## Les dates qui tuent

Dimanche, sept heures. Une cliente écrit à Inès : « votre site est piraté, mon navigateur m'interdit d'entrer ». Le site n'est pas piraté. Son certificat a expiré à minuit.

Rien n'est tombé en panne. Aucun disque n'a lâché, personne n'a rien touché. **C'est justement parce que personne n'a rien touché.**

### Une panne écrite d'avance

L'expiration est une panne curieuse : on en connaît la date et l'heure à la seconde près, des mois à l'avance, et elle surprend tout le monde quand même. Trois raisons :

- celui qui a installé le certificat est parti, ou l'a oublié ;
- le rappel arrive par courriel, dans une boîte que personne n'ouvre ;
- **on ne savait même pas que ce certificat existait.**

La troisième est la pire. On ne renouvelle que ce que l'on connaît.

::: info
En 2017, l'entreprise américaine Equifax s'est fait voler les données de plus de cent quarante millions de personnes. Elle possédait pourtant un appareil chargé d'inspecter le trafic chiffré. Le certificat de cet appareil avait expiré depuis longtemps : il laissait tout passer sans regarder. Dix-neuf mois, selon l'enquête du Congrès américain. Le 29 juillet, quelqu'un l'a enfin remplacé, et un trafic suspect est apparu à l'écran aussitôt. Plus de trois cents autres certificats de la maison étaient périmés, eux aussi.
:::

### Le premier inventaire : le registre

Commençons par ce que nous avons signé nous-mêmes. Tout est dans `index.txt`, mais ses dates sont écrites pour les machines. Un petit script les remet d'aplomb, et ne garde que les certificats valides (`V`) :

{{step:ch35-registre}}

Regardez la première ligne. Le certificat du **répondeur OCSP**, celui du chapitre 24, meurt avant tous les autres. Nous lui avions donné trente jours. L'auriez-vous deviné ?

Le jour de sa mort, la boutique marchera toujours. Mais plus personne ne croira nos réponses « ce certificat est bon ». Notez la date, nous la réglerons au chapitre 37.

E1 n'est pas seule. La racine tient ses propres registres, à la cave :

{{step:ch35-racines}}

### Le deuxième inventaire : le réseau

Le registre dit ce que nous avons **signé**. Il ne dit ni où c'est installé, ni ce que les autres ont apporté : l'imprimante avec son certificat d'usine, le boîtier du prestataire, le serveur monté « juste pour un test ».

Pour ceux-là, on ouvre les yeux. Qui, dans la maison, répond sur un port où l'on parle d'ordinaire TLS ?

{{step:ch35-balayer}}

Puis on demande à chaque porte de montrer sa carte. Peu importe qui l'a posée là :

{{step:ch35-montrer}}

::: warning
On ne balaie que **son** réseau, avec l'accord de celui qui en répond. Le même geste chez le voisin s'appelle une intrusion.
:::

### Une question à laquelle on répond par oui ou non

Lire des dates, un humain le fait bien une fois. Pas tous les matins. OpenSSL possède une option faite pour les scripts :

{{step:ch35-checkend}}

`-checkend` compte en secondes : « ce certificat sera-t-il mort dans sept jours ? ». Non : code 0. « Et dans quarante-cinq ? » Oui : code 1. Le script n'a rien à lire, il regarde le code.

### Le veilleur

{{step:ch35-veilleur}}

Trois choses méritent qu'on s'y arrête.

**Il interroge le serveur, pas le fichier.** C'est l'erreur classique : le fichier a été remplacé, personne n'a rechargé Nginx, et le serveur montre encore l'ancien. Le seul certificat qui compte est celui que reçoit le client.

**Un serveur muet est une alerte.** Un veilleur qui ne dit rien quand il ne peut pas vérifier est pire que pas de veilleur du tout.

**Il surveille aussi la liste de révocation**, et de la même façon : il va la chercher à son adresse publique, comme un client. Une liste toute fraîche dans `/root/emettrice` ne sert à rien si la vitrine montre encore celle de la semaine dernière. À moins de deux jours de sa fin, il crie. Souvenez-vous du chapitre 26 : une liste périmée chez un portier sévère, et plus personne n'entre.

Il ne reste qu'à le réveiller tous les matins :

{{step:ch35-cron}}

::: info
Dans une vraie maison, l'alerte partirait vers l'outil de supervision, qui sait réveiller quelqu'un. L'important n'est pas l'outil : c'est qu'un **humain nommé** reçoive le message, et qu'un second le reçoive quand le premier est en congé.
:::

### Deux seuils, pas un

Avec un seul seuil, on s'habitue. « Oui, il dit ça depuis trois semaines. » Prenez-en deux :

| Reste | Ce que cela veut dire | Qui agit |
|---|---|---|
| un tiers de la vie | c'est l'heure de renouveler | le robot (chapitre 37) |
| un sixième de la vie | le robot aurait déjà dû le faire | **un humain, aujourd'hui** |

On compte en fraction de vie, pas en jours. « Trente jours » a du sens pour un certificat d'un an. Pour un certificat de trente jours, c'est une alarme qui sonne sans arrêt.

Notre `45` est généreux, et c'est voulu : aujourd'hui, nos certificats de quatre-vingt-dix jours sont renouvelés à la main, et un humain a besoin de temps. Dès que le robot s'en chargera, avec des certificats plus courts, il faudra le baisser. Nous le ferons au chapitre 37, et je vous conseille de l'écrire quelque part : c'est typiquement ce que l'on oublie.

::: audit
- Existe-t-il **une** liste de tous les certificats, avec pour chacun : où il est, qui en répond, qui l'a signé, quand il meurt ?
- Comment découvre-t-on ceux que personne n'a déclarés ?
- La surveillance interroge-t-elle les **serveurs** ou seulement les fichiers ?
- Surveille-t-on aussi l'autorité, les répondeurs, les listes de révocation, et les ancres ?
- Quand l'alerte a-t-elle sonné pour la dernière fois ? Qui a répondu ?
:::

::: question
À vous de jouer. Le veilleur est installé sur `SRV-AC`. Un vendredi, `SRV-AC` tombe en panne. Que se passe-t-il pour l'alerte du lundi ?
:::

Il n'y en a pas. Et le silence ressemble exactement à une bonne nouvelle. On surveille donc aussi le surveillant : il envoie un « tout va bien » chaque matin, et c'est **l'absence** de ce message qui alarme.

::: summary
- L'expiration est une panne dont on connaît la date. On la rate parce qu'on ne sait pas que le certificat existe.
- Deux inventaires se complètent : le **registre** (ce que l'on a signé) et le **réseau** (ce qui répond).
- `-checkend SECONDES` répond par un code de retour.
- On surveille ce que le serveur **montre**, pas ce que contient le fichier.
- Listes de révocation, répondeur OCSP et autorités expirent aussi.
:::
