## Mettre les clés à l'abri

Voilà longtemps que ce livre vous promet ce chapitre. « La clé est sur le disque, nous y reviendrons. » Nous y revenons.

### Faisons les comptes

Où sont nos clés privées ? Ne répondez pas de mémoire. Demandez à la machine :

```console
root@srv-ac:~/emettrice# grep -rl 'PRIVATE KEY' /etc /root 2> /dev/null | while read -r f; do
  grep -q ENCRYPTED $f && etat='chiffree' || etat='en clair'
  echo "$etat  $f"
done
en clair  /etc/ssh/ssh_host_rsa_key
en clair  /etc/ssh/ssh_host_ecdsa_key
en clair  /etc/ssh/ssh_host_ed25519_key
chiffree  /root/emettrice/private/emettrice.key
en clair  /root/emettrice/private/ocsp.key
en clair  /root/essais/faux.key
en clair  /root/alpage/alpage.key
en clair  /root/alpage/vaches.key
en clair  /root/alpage/boutique.key
en clair  /root/alpage/melange.key
en clair  /root/alpage/adresse.key
en clair  /root/horodatage/tsa.key
en clair  /root/ssh/ac_machines
en clair  /root/ssh/ac_personnes
```

Quatorze clés sur un seul serveur, dont une seule chiffrée. Deux surprises désagréables dans cette liste :

- `ac_machines` et `ac_personnes`, les deux autorités SSH du chapitre 32. Qui les copie entre partout ;
- `alpage.key`, l'autorité du chalet. Elle est tenue en laisse (chapitre 28), et c'est heureux.

Et la seule clé chiffrée a sa phrase secrète dans le fichier d'à côté, depuis le chapitre 23.

::: warning
Un fichier se copie en silence. Rien ne manque après le passage du voleur. **On ne s'aperçoit jamais qu'une clé a été copiée**, seulement, un jour, qu'elle a servi.
:::

### S'en servir sans la voir

Une idée simple règle la moitié du problème : celui qui **utilise** la clé n'est pas celui qui la **détient**.

Vous en avez déjà un exemple sous la main, l'agent SSH. C'est un petit programme. On lui confie une clé, il la garde en mémoire, et il signe pour nous. Cachons ensuite le fichier :

```console
root@srv-web:~/robot# eval $(ssh-agent)
Agent pid 1909
root@srv-web:~/robot# ssh-add /root/.ssh/robot
Identity added: /root/.ssh/robot (robot)
root@srv-web:~/robot# mv /root/.ssh/robot /root/.ssh/robot.absente
root@srv-web:~/robot# ssh root@srv-ac.combelune.example defi boutique.combelune.example
f0da881bbb7f421dc9d6433cd8ffc86d
root@srv-web:~/robot# ssh-add -L
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEed9OAS0dqzn3vXksPceQgJ+cuJfyzFEdTwnzmZl5+Z robot
```

La connexion a réussi, et le fichier n'est plus là ! `ssh` a envoyé à l'agent les octets à signer, l'agent a rendu une signature. À la question « montre-moi tes clés », il ne donne que la partie publique. Il n'existe **aucune commande** pour lui demander la clé privée.

```console
root@srv-web:~/robot# ssh-add -D
All identities removed.
root@srv-web:~/robot# ssh -o BatchMode=yes root@srv-ac.combelune.example defi boutique.combelune.example
root@srv-ac.combelune.example: Permission denied (publickey,password).
root@srv-web:~/robot# mv /root/.ssh/robot.absente /root/.ssh/robot
root@srv-web:~/robot# eval $(ssh-agent -k)
Agent pid 1909 killed
```

Agent vidé, plus de clé, plus d'accès.

L'agent n'est qu'un programme, et `root` peut fouiller sa mémoire. Mais remplacez-le par une puce, coulée dans la résine, qui s'efface quand on l'ouvre. Vous venez de comprendre toute la famille des coffres.

### La famille des coffres

| Le coffre | À quoi il ressemble | Pour quelle clé |
|---|---|---|
| **TPM** | une puce soudée dans l'ordinateur | l'identité d'un poste ou d'un serveur |
| **Carte à puce**, clé USB de sécurité | dans la poche, protégée par un code | l'identité d'une personne |
| **HSM** | un boîtier dans une baie, ou un service dans le cloud | une autorité de certification |

Tous suivent la même règle : **la clé naît dedans, et n'en sort pas**. On leur envoie une empreinte, ils rendent une signature.

Le HSM ajoute de quoi tenir une autorité : un journal que l'on ne peut pas effacer, un débit de milliers de signatures par seconde, et l'obligation de réunir plusieurs personnes pour les gestes graves. Les autorités publiques n'ont pas le choix, leurs règles l'exigent. Vous verrez souvent écrit « FIPS 140-3, niveau 3 » : c'est une norme américaine qui certifie, en gros, que le boîtier résiste à quelqu'un muni d'outils.

Comment OpenSSL ou Windows parlent-ils à ces objets de marques différentes ? Par une interface commune, **PKCS#11**. Le programme dit « signe ceci avec la clé numéro 3 », et le pilote du fabricant traduit. Windows a sa propre interface, avec des *fournisseurs* : c'est elle que vous avez croisée au chapitre 34.

::: info
Notre laboratoire n'a pas de puce à vous prêter. Les commandes changent d'un fabricant à l'autre. Le principe, non.
:::

::: question
Avec un HSM, un voleur devenu `root` sur `SRV-AC` ne peut donc plus rien faire ?
:::

Attention, c'est le piège. Il ne peut plus **emporter** la clé. Mais tant qu'il est là, il peut demander au boîtier de signer ce qu'il veut. Le HSM transforme une catastrophe définitive en un incident borné : le jour où vous chassez l'intrus, il repart les mains vides, et le journal du boîtier vous dit combien de fois il s'est servi. C'est énorme, mais ce n'est pas magique.

### Aucun de vous n'a la clé

Reste la question de la cave. Au chapitre 12, nous avons coupé la phrase de la racine en deux : une moitié pour Blanche, l'autre pour Anselme. Personne ne peut agir seul, c'est bien. Mais il faut **les deux**. Le jour où Anselme est à l'hôpital, la racine est muette, et ce sera ce jour-là que l'on aura besoin d'elle. Ajouter des copies ? Chacune est une fuite possible. Et une moitié de phrase aide déjà beaucoup à deviner l'autre.

Il faudrait un secret tel que **deux personnes sur trois** suffisent à l'ouvrir, et qu'une seule n'apprenne **rien**. Impossible ? Un cryptographe nommé Adi Shamir a trouvé en 1979 une solution qui tient sur une nappe en papier.

Prenez une feuille quadrillée. Par **un** point passent une infinité de droites. Par **deux** points, une seule.

Le secret est l'endroit où la droite coupe l'axe vertical. On tire une pente au hasard, on trace la droite, et l'on donne un point à chacun. Pour le code du coffre, 4817 :

```console
root@pc-admin:~/atelier# P=9973 CODE=4817 PENTE=2306
root@pc-admin:~/atelier# for x in 1 2 3; do echo "part $x : $(( (CODE + PENTE * x) % P ))"; done
part 1 : 7123
part 2 : 9429
part 3 : 1762
root@pc-admin:~/atelier# unset CODE PENTE
```

(On compte modulo un nombre premier, comme une horloge à 9973 heures, pour que les parts ne trahissent rien par leur taille.)

Blanche reçoit la part 1, Anselme la 2, Inès la 3. Le jour venu, deux d'entre eux suffisent, **n'importe lesquels** :

```console
root@pc-admin:~/atelier# echo "parts 1 et 2 : $(( ((2 * 7123 - 9429) % P + P) % P ))"
parts 1 et 2 : 4817
root@pc-admin:~/atelier# echo "parts 2 et 3 : $(( ((3 * 9429 - 2 * 1762) % P + P) % P ))"
parts 2 et 3 : 4817
root@pc-admin:~/atelier# echo "parts 1 et 3 : $(( ((3 * 7123 - 1762) * 4987 % P + P) % P ))"
parts 1 et 3 : 4817
```

Et si Blanche essaie toute seule ?

```console
root@pc-admin:~/atelier# for pente in 1 2 3 2306 9000; do echo "pente $pente : le code serait $(( ((7123 - pente) % P + P) % P ))"; done
pente 1 : le code serait 7122
pente 2 : le code serait 7121
pente 3 : le code serait 7120
pente 2306 : le code serait 4817
pente 9000 : le code serait 8096
```

Pour chaque pente imaginable, un code possible. Tous les codes se valent. Elle n'est pas « à moitié » du secret : elle n'a **rien**.

::: remember
C'est ce qu'on appelle un partage **M parmi N**. Les HSM sérieux le font avec des cartes à puce : trois cartes sur cinq pour réveiller la clé de la racine. C'est l'instant le plus spectaculaire d'une vraie cérémonie.
:::

::: warning
Notre exemple sert à comprendre. Avec 9973 codes possibles, un voleur les essaie tous. On ne fabrique pas son propre partage pour de vrai : on prend celui du boîtier, ou un outil éprouvé.
:::

### Que faire lundi matin ?

La Fruitière ne va pas acheter un boîtier à vingt mille euros. Voici un ordre raisonnable, du moins cher au plus cher :

1. **Effacer** les clés qui ne servent plus. `/root/essais` traîne pour rien sur `SRV-AC`. Et `/root/alpage`, l'autorité du chalet, n'a rien à faire ici : qu'on la porte au chalet, puis qu'on l'efface. Gratuit.
2. **Sortir la phrase des sauvegardes.** Une sauvegarde qui contient la clé *et* sa phrase est une clé en clair. Gratuit, et nous ne l'avons pas fait. Retenez-le, cela va compter.
3. **Une clé USB de sécurité** par personne qui a du pouvoir. Le prix d'un bon fromage.
4. **La racine sur deux clés matérielles**, dans deux coffres.
5. **Un petit HSM** pour l'émettrice, ou l'émettrice confiée à un service qui en possède un.

::: audit
- Existe-t-il une liste des clés privées, avec leur emplacement et leur protection ?
- Les sauvegardes contiennent-elles des clés ? Qui peut les lire ?
- La clé d'autorité est-elle **née** dans le matériel ? Une clé importée a vécu dehors, et une copie existe peut-être.
- Combien de personnes faut-il réunir pour réveiller la racine ? Que se passe-t-il si l'une d'elles part ?
- Qui lit le journal du boîtier ?
:::

::: summary
- Une clé dans un fichier se copie sans laisser de trace.
- Un coffre (TPM, carte à puce, HSM) **signe sans montrer** sa clé. PKCS#11 est la langue commune.
- Un intrus peut encore s'en **servir** tant qu'il est là, mais il ne l'emporte pas.
- Le partage **M parmi N** : deux parts ouvrent, une seule n'apprend rien.
- Commencez par effacer les clés inutiles et nettoyer les sauvegardes.
:::
