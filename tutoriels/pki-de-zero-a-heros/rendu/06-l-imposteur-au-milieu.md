## L'imposteur au milieu

Nous avons l'empreinte, les deux clés et la signature. L'affaire semble réglée : Anselme signe chaque étiquette, publie sa clé publique sur le site, et les clients vérifient. Faisons-le.

### Le plan parfait

Depuis `PC-ADMIN`, déposons l'étiquette, sa signature et la clé publique sur la boutique :

```console
root@pc-admin:~/atelier# scp anselme.pub etiquette.txt etiquette.sig root@srv-web:/var/www/site/
anselme.pub                                  100%  178     0.2KB/s   00:00
etiquette.txt                                100%   49     0.1KB/s   00:00
etiquette.sig                                100%   71     0.1KB/s   00:00
root@pc-admin:~/atelier# ssh root@srv-web ls /var/www/site
anselme.pub  etiquette.sig  etiquette.txt  index.html
```

Puis, sur `PC-CLIENT`, un client prudent télécharge le tout et vérifie :

```console
root@pc-client:~# mkdir -p /root/achats && cd /root/achats
root@pc-client:~/achats# curl -s -O http://boutique.combelune.example/anselme.pub
root@pc-client:~/achats# curl -s -O http://boutique.combelune.example/etiquette.txt
root@pc-client:~/achats# curl -s -O http://boutique.combelune.example/etiquette.sig
root@pc-client:~/achats# openssl dgst -sha256 -verify anselme.pub -signature etiquette.sig etiquette.txt
Verified OK
```

`Verified OK`. Le client est rassuré, Blanche sourit, Inès propose de rentrer tôt.

### Le Faussaire se met au travail

De l'autre côté d'Internet, sur `PC-FAUSSAIRE`, quelqu'un a lu les mêmes chapitres que vous :

```console
root@pc-faussaire:~# apt install -y nginx > /dev/null 2>&1
root@pc-faussaire:~# cd /var/www/html
root@pc-faussaire:/var/www/html# echo 'Meule 1187, Combelune, 36 mois, affineur Anselme' > etiquette.txt
root@pc-faussaire:/var/www/html# openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out /root/moi.key
root@pc-faussaire:/var/www/html# openssl pkey -in /root/moi.key -pubout -out anselme.pub
root@pc-faussaire:/var/www/html# openssl dgst -sha256 -sign /root/moi.key -out etiquette.sig etiquette.txt
root@pc-faussaire:/var/www/html# ls
anselme.pub  etiquette.sig  etiquette.txt  index.html  index.nginx-debian.html
```

Il a monté son propre serveur, écrit une étiquette à **36 mois**, fabriqué une paire de clés, signé, et baptisé sa clé publique… `anselme.pub`. Aucune loi mathématique n'interdit d'appeler un fichier comme on veut.

Il lui reste à attirer le client. Dans la vraie vie, il y a dix façons : un DNS empoisonné, un point d'accès Wi-Fi nommé « Gare-Gratuit », une faute de frappe dans l'adresse. Nous ferons simple, en écrivant une ligne dans le fichier `hosts` du client :

```console
root@pc-client:~/achats# echo '203.0.113.66 boutique.combelune.example' >> /etc/hosts
root@pc-client:~/achats# curl -s -O http://boutique.combelune.example/anselme.pub
root@pc-client:~/achats# curl -s -O http://boutique.combelune.example/etiquette.txt
root@pc-client:~/achats# curl -s -O http://boutique.combelune.example/etiquette.sig
root@pc-client:~/achats# openssl dgst -sha256 -verify anselme.pub -signature etiquette.sig etiquette.txt
Verified OK
root@pc-client:~/achats# cat etiquette.txt
Meule 1187, Combelune, 36 mois, affineur Anselme
```

**`Verified OK`.** Relisez cette ligne. La signature est mathématiquement parfaite. Le contenu est faux. Le client a suivi la procédure à la lettre, et il vient d'acheter du caoutchouc.

<figure><img src="figures/imposteur.svg" alt="Le client croit parler à la boutique, il parle au Faussaire, qui lui donne sa propre clé publique sous le nom d'Anselme"/><figcaption>La signature est bonne. C'est le nom sur la clé qui est faux.</figcaption></figure>

### Où est le trou ?

Ce n'est ni SHA-256, ni les courbes elliptiques. Ils ont fait exactement leur travail : ils ont prouvé que l'étiquette a été signée **par la clé privée qui correspond à la clé publique que voici**.

La seule question à laquelle personne n'a répondu est : **à qui est cette clé publique ?**

Le client l'a reçue par le même chemin que le reste. Qui contrôle le chemin contrôle la clé, et qui contrôle la clé contrôle la vérité. Cette attaque s'appelle **l'homme du milieu** (*man in the middle*), et aucune quantité de cryptographie ne l'arrête tant que l'on n'a pas répondu à cette question.

::: question
Et si le client gardait la clé d'Anselme la première fois, et comparait ensuite ?
:::

C'est une vraie solution, et elle a un nom : *trust on first use*, la confiance à la première rencontre. SSH fonctionne ainsi quand il vous demande « êtes-vous sûr ? » et que vous répondez `yes` sans lire. Elle suppose que la **première** fois se passe bien, et elle laisse désemparé le jour où la clé change pour une bonne raison.

On pourrait aussi donner la clé en main propre à chaque client. Quarante mille clients. Anselme est d'accord pour faire la tournée, mais il demande un délai.

### L'idée

Reprenons notre crémier de Lille. Il ne connaît pas la Fruitière, mais il connaît l'interprofession.

Et si quelqu'un que le client connaît **déjà** signait un petit papier disant :

> Moi, l'interprofession, je déclare que la clé publique `04:5c:a6…` appartient bien à Combelune.

Ce papier peut voyager par n'importe quel chemin, même le pire. Le Faussaire peut le lire, le copier, le retarder. Mais il ne peut pas en écrire un à **sa** clé, parce qu'il n'a pas la clé privée de l'interprofession. Et s'il change une lettre au vrai, la signature tombe.

Un nom, une clé publique, et la signature d'un tiers qui les lie. Vous venez d'inventer le **certificat**. L'idée a été publiée en 1978, dans le mémoire d'un étudiant du MIT, Loren Kohnfelder. Il cherchait à éviter d'interroger un annuaire à chaque message.

Avant d'aller plus loin, remettons le client sur le droit chemin :

```console
root@pc-client:~/achats# sed -i '/203.0.113.66/d' /etc/hosts
root@pc-client:~/achats# curl -s http://boutique.combelune.example/etiquette.txt
Meule 1187, Combelune, 12 mois, affineur Anselme
```

Douze mois. Les vrais.

### À vous de jouer

La première partie se termine : tous les outils sont sur la table. Anselme veut écrire à Blanche un mot que **personne d'autre** ne puisse lire, et dont Blanche soit **certaine** qu'il vient de lui. Anselme possède `anselme.key`. Blanche possède `boite.key`, la clé RSA du chapitre 4. On suppose, pour une fois, que chacun connaît la vraie clé publique de l'autre.

Quelles clés faut-il, dans quel ordre, et qui utilise laquelle ? Écrivez les quatre gestes sur un papier avant de lire la suite.

Le corrigé, sur `PC-ADMIN` :

```console
root@pc-admin:~/atelier# echo 'Blanche, la cave 3 chauffe. Anselme' > mot.txt
root@pc-admin:~/atelier# openssl dgst -sha256 -sign anselme.key -out mot.sig mot.txt
root@pc-admin:~/atelier# openssl pkeyutl -encrypt -pubin -inkey boite.pub -in mot.txt -out mot.enc
root@pc-admin:~/atelier# openssl pkeyutl -decrypt -inkey boite.key -in mot.enc | tee recu.txt
Blanche, la cave 3 chauffe. Anselme
root@pc-admin:~/atelier# openssl dgst -sha256 -verify anselme.pub -signature mot.sig recu.txt
Verified OK
```

Quatre gestes, quatre clés, aucune ne sert deux fois :

| Geste | Qui | Avec quelle clé |
| --- | --- | --- |
| signer | Anselme | **sa** privée |
| chiffrer | Anselme | la publique de **Blanche** |
| déchiffrer | Blanche | **sa** privée |
| vérifier | Blanche | la publique d'**Anselme** |

Si vous avez hésité entre deux lignes, relisez le tableau du chapitre 5. Il resservira jusqu'à la dernière page. Et gardez en tête le « on suppose » de l'énoncé : c'est lui que tout le reste du livre va remplacer par une preuve.

::: summary
- Une signature valide prouve qu'une clé a signé. Elle ne dit pas **à qui est la clé**.
- Si la clé publique arrive par le même chemin que le message, celui qui tient le chemin peut remplacer les deux : c'est l'attaque de **l'homme du milieu**.
- La réponse est de faire signer le couple **nom + clé publique** par un tiers que l'on connaît déjà. Ce papier est un **certificat**.
- Il reste toujours une clé à recevoir autrement que par le réseau : celle du tiers. Une seule, une fois, avec soin.
:::
