## TP final : l'autorité est compromise

::: info
Lab de départ : `labs/37-renouvellement.json`, si vous n'avez pas suivi les chapitres précédents d'une traite.
:::

Lundi, 7 h 10. Un message d'une cliente fidèle : « La boutique me demande de payer *ici*, avec un lien bizarre. C'est normal ? Le cadenas est là. »

Vous regardez la boutique. Rien d'anormal.

Vous connaissez la suite de la phrase, n'est-ce pas ? **Ce n'est pas la boutique qu'elle a vue.** Et le cadenas est là.

::: question
À vous de jouer. Avant de lire plus loin, prenez une feuille. Vous avez une autorité, un faussaire et un cadenas valide. Que vérifiez-vous d'abord ? Dans quel ordre agissez-vous ? Qui appelez-vous ? Accordez-vous dix minutes, ce sont les plus utiles du livre.
:::

### Comment on en est arrivé là

Remontons d'une nuit. Comme tous les dimanches, `SRV-AC` a préparé sa sauvegarde :

{{step:ch43-sauvegarde}}

Elle est partie sur un disque partagé, que tout le monde pouvait lire. Que contient-elle ? La clé de l'émettrice E1, chiffrée. Et `phrase`, le fichier d'à côté.

Le Faussaire n'a rien eu à casser :

{{step:ch43-forger}}

Relisez ses commandes. Vous les connaissez **toutes** : ce sont les vôtres, celles du chapitre 14. Il n'est pas entré chez vous. Il est *devenu* vous.

Et voici ce que voit la cliente, une fois que son DNS a été trompé (l'option `--resolve` joue ce rôle) :

{{step:ch43-piege}}

Aucun avertissement. Le client a bien fait son travail : la chaîne est parfaite.

### 7 h 20 : comprendre

Demandez à la cliente le certificat qu'elle a reçu :

{{step:ch43-montrer}}

Émis par **notre** E1. Regardons si nous l'avons signé :

{{step:ch43-registre}}

Zéro ligne dans le registre. Et le répondeur OCSP dit `unknown` : il ne connaît pas ce numéro.

::: remember
Un certificat signé par votre clé et **absent de votre registre** : deux explications seulement. Ou bien l'un de vous a signé en contournant le registre, avec `openssl x509 -req`, comme nous l'avons fait au chapitre 28 : une question posée à voix haute suffit à le savoir. Ou bien quelqu'un d'autre a la clé. Ici, le site vend du faux fromage, et personne n'a rien signé. Ce n'est plus un incident sur un certificat. C'est la fin d'une autorité.
:::

::: question
Et si je révoquais juste ce numéro-là ?
:::

Il en a peut-être fait dix autres. Vous ne les connaissez pas, et vous ne les connaîtrez jamais tous. C'est exactement la situation de DigiNotar. Tant que E1 vit, il signe.

### 7 h 30 : le plan

La racine, elle, est à la cave, sans câble. **C'est pour ce matin que nous l'y avons mise.** Rien n'est perdu :

1. fabriquer une nouvelle émettrice, **E2**, avec une nouvelle clé ;
2. à la cave : signer E2, révoquer E1 ;
3. publier la mauvaise nouvelle ;
4. tout réémettre sous E2 ;
5. s'occuper des clients qui n'écoutent pas les listes.

Et, en même temps, prévenir. Blanche appelle la gendarmerie et la banque. Inès met un message sur la page d'accueil et sur les réseaux de la Fruitière, avec l'heure et ce que les clients doivent faire. Pas demain. Maintenant.

Qui est touché ? Tout ce que E1 a signé et qui est encore valide :

{{step:ch43-valides}}

Voilà pourquoi on tient un registre.

::: warning
Révoquer d'abord et remplacer ensuite coupe le service pendant tout l'intervalle. Remplacer d'abord laisse le Faussaire travailler un peu plus. Il n'y a pas de bonne réponse, seulement une décision, prise par Blanche et notée avec l'heure. Ici, nous descendons **une seule fois** à la cave et nous faisons les deux.
:::

### 7 h 45 : une nouvelle émettrice

{{step:ch43-cle-e2}}

{{step:ch43-demande}}

La phrase est neuve, elle aussi. L'ancienne est dans la poche du Faussaire.

### 8 h : à la cave

Les témoins sont là, le procès-verbal aussi. On recopie la demande, on compare l'empreinte lue à voix haute, on signe :

{{step:ch43-signer}}

Et maintenant le geste que l'on espère ne jamais faire :

{{step:ch43-rayer-r1}}

{{step:ch43-liste-r1}}

La raison est `CACompromise`. Elle dit au monde : ne croyez plus **rien** de ce que cette autorité a signé, pas même ce qui date d'avant.

::: question
C'est fini ?
:::

Non, et c'est le piège de ce TP. Au chapitre 29, pendant la relève, E1 a reçu un **second** certificat, signé par la racine R2. Même clé, même nom, autre signature. Qui fait confiance à R2 accepte toujours E1. Il faut la rayer deux fois :

{{step:ch43-rayer-r2}}

{{step:ch43-liste-r2}}

::: remember
On ne révoque pas une clé, on révoque **un certificat**. Si la même clé en a plusieurs, il faut les trouver tous.
:::

On remonte de la cave avec trois fichiers, tous publics :

{{step:ch43-rapporter}}

{{step:ch43-coller}}

Le verdict tient en deux lignes : E2 est acceptée, E1 est refusée.

### 8 h 30 : publier

{{step:ch43-publier-racines}}

En regardant bien, une surprise : `racine-r2.crl` n'avait **jamais été publiée**. Son adresse est écrite dans des certificats depuis le chapitre 29, et le fichier n'existait pas. Personne ne s'en était aperçu, parce que personne n'avait eu besoin de lire cette liste. On découvre ses oublis le jour où ils comptent. Notez-le pour la suite.

::: info
Dans la vraie vie, quelqu'un aurait crié bien plus tôt : l'autorité Windows du chapitre 34. Au démarrage, AD CS vérifie si son propre certificat a été révoqué. Il cherche donc la liste de R2, ne la trouve pas, et le service refuse de démarrer, avec l'erreur `0x80092013`, « le serveur de révocation est hors connexion ». Notre simulateur ne fait pas ce contrôle. Si vous montez cette hiérarchie pour de bon, publiez la liste de la racine **avant** d'installer l'autorité Windows.
:::

### 8 h 40 : remettre l'émettrice au travail

Le règlement ne change pas, seuls les noms changent :

{{step:ch43-reglement}}

{{step:ch43-phrase}}

{{step:ch43-liste-e2}}

{{step:ch43-ocsp}}

::: warning
La phrase est de nouveau dans un fichier, à côté de la clé. Nous n'avons pas mieux ce matin, et la boutique doit rouvrir. Mais on l'écrit noir sur blanc dans le registre des écarts, avec une date de fin. Et, cette fois, la sauvegarde l'exclut.
:::

### 9 h : tout réémettre

Le robot du chapitre 36 va nous sauver la matinée. Il suffit de donner la nouvelle chaîne aux serveurs, et de lui demander de renouveler :

{{step:ch43-porter-chaine}}

{{step:ch43-serveurs}}

Deux sites, deux nouvelles clés, zéro coupure. Sans lui, il aurait fallu refaire à la main, sous pression, tout le chapitre 18.

Pour les personnes, leurs demandes sont encore dans l'atelier. **Leurs** clés n'ont pas fui, on peut donc les garder :

{{step:ch43-personnes}}

Anselme peut de nouveau entrer.

::: info
Il reste deux clients. `R-COMBELUNE` garde un certificat signé par E1, et le tunnel du chalet tombera quand son voisin lira la nouvelle liste : refaites l'inscription du chapitre 33 avec E2, c'est votre exercice. Quant à l'autorité Windows W1, elle n'a rien : elle est signée par R2, non par E1. Une bonne hiérarchie, c'est une cloison étanche.
:::

### 10 h : est-ce que ça marche ?

La vraie boutique d'abord :

{{step:ch43-vraie}}

Signée par E2. Et la fausse ? E1 est révoquée, le monde entier est prévenu :

{{step:ch43-fausse}}

Aïe.

La cliente tombe **toujours** dans le piège. Vous savez pourquoi depuis le chapitre 24 : son programme ne lit pas les listes. Donnez-les-lui, et tout change :

{{step:ch43-avec-liste}}

La révocation est correcte, publiée, signée, et n'atteint que ceux qui la lisent. Que faire des autres ?

### 11 h : aller jusqu'aux clients

Sur le poste de Blanche, sous Windows, même déception :

{{step:ch43-blanche}}

Mais Windows possède un magasin que nous n'avons pas encore ouvert : `Disallowed`, les **certificats non autorisés**. Tout ce que l'on y range est refusé, sans lire aucune liste. Et l'on y met les **deux** certificats de E1 :

{{step:ch43-interdire}}

{{step:ch43-blanche-apres}}

La fausse boutique est refusée, la vraie fonctionne. Dans un domaine, une stratégie de groupe pousse ce réglage sur tous les postes en une matinée.

::: info
C'est ainsi que les autorités tombées ont été bannies pour de vrai. Microsoft a mis à jour ce magasin sur toute la planète pour DigiNotar. Les navigateurs, eux, livrent leur propre liste, avec leurs mises à jour. Pour un site public, on prévient donc aussi les éditeurs des navigateurs : ils sont les seuls à pouvoir atteindre tout le monde.
:::

Pour les machines Linux, pas de magasin des interdits dans `/etc/ssl/certs`. Il reste deux armes : donner les listes à chaque programme qui sait les lire, comme notre `nginx` du chapitre 26, ou changer de racine. C'est radical, et c'est ce qu'il aurait fallu faire si la fuite avait touché la cave.

### Le soir : ce que l'on retient

On se réunit, on ne cherche pas un coupable, et l'on remplit ce tableau :

| Ce qui s'est passé | Ce que l'on change | Avant le |
|---|---|---|
| La sauvegarde contenait la clé et sa phrase | exclure `private/` ; sauvegarde de la clé séparée, chiffrée, au coffre | ce soir |
| Le partage était lisible par tous | droits revus ; une revue par trimestre | vendredi |
| Personne n'a vu les faux certificats | comparer au registre les certificats rencontrés sur le réseau | fin du mois |
| La liste de R2 n'était pas publiée | le veilleur surveille aussi les listes des racines | demain |
| La phrase de E2 est encore sur le disque | un coffre matériel, chapitre 38 | à fixer par Blanche |

La colonne de droite est la seule qui compte.

### Le bilan

De 7 h 10 à 11 h. DigiNotar a mis plus d'un mois à parler, et en est morte. Vous avez perdu une émettrice et gardé une racine, un registre et la confiance de vos clients.

::: audit
- La procédure « autorité compromise » existe-t-elle ? A-t-elle été **jouée** une fois, avec un chronomètre ?
- Connaît-on **tous** les certificats qui portent la clé de chaque autorité, y compris les certificats croisés ?
- Qui a le droit de décider de révoquer une émettrice ? Un dimanche ? Et si cette personne ne répond pas ?
- Chaque adresse de liste écrite dans un certificat répond-elle, aujourd'hui, avec une liste à jour ?
- Quels clients ignorent les listes, et comment les atteint-on ?
:::

::: summary
- Un certificat valide absent du registre, que personne chez vous n'a signé, signifie que **la clé de l'autorité a fui**.
- On remplace l'émettrice, on la révoque avec `CACompromise`, on réémet. La racine hors ligne rend cela possible en une matinée.
- On révoque **chaque** certificat qui porte la clé, y compris les croisés.
- Beaucoup de clients ignorent les listes : il faut aller les chercher, avec `Disallowed` sous Windows, avec les éditeurs pour les navigateurs.
- Prévenir vite n'est pas une option.
:::
