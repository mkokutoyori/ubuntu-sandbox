## TP : l'hôtel ouvre une annexe

Mme Sapin arrive avec un plan roulé sous le bras et le sourire des grands jours. Elle a acheté le terrain d'à côté. Six cabanes en bois au bord de l'étang : l'Annexe des Roseaux.

« Les premiers clients arrivent ce soir. Vous vous occupez de l'informatique, n'est-ce pas ? »

Ce soir. Bien sûr. Heureusement, vous avez passé huit chapitres à vous préparer à cette phrase.

### Le sujet

1. **Avant de toucher à quoi que ce soit**, vérifiez que la base est en forme : les tablespaces sont-ils tous en ligne ? Y a-t-il eu des erreurs dans la dernière heure ?
2. Créez un tablespace `annexe_data` : un fichier de 5 Mo, qui grandit de 5 Mo en 5 Mo, sans jamais dépasser 100 Mo. Le compte `hotel` pourra y occuper 50 Mo au plus.
3. Créez-y deux tables : `annexe_chambres`, avec les six cabanes (numéros 401 à 406, catégorie `CABANE`, 119 euros la nuit), et `annexe_passages`, qui reprendra l'ancien cahier du propriétaire. L'index de la clé primaire ira dans `hotel_index`.
4. Chargez les 40 000 lignes du cahier. (Nous vous donnons la requête, il n'est pas question de les taper.) Combien de place occupent-elles ? Le fichier a-t-il grandi ?
5. Ouvrez un service réseau `annexe`, et vérifiez depuis `PC-ADMIN` que la réception peut s'y connecter.
6. Chaque matin à 5 heures, Mme Sapin veut le nombre de passages de la veille, dans une table `annexe_releves`. Automatisez, et **essayez**.
7. À peine tout cela terminé, le téléphone sonne : « Je n'arrive pas à changer le prix de la cabane 403, ça tourne depuis dix minutes ! » Diagnostiquez et réparez.
8. Terminez par un petit rapport de contrôle, en une seule requête si vous vous sentez en forme.

Voici la requête de l'étape 4 :

```sql
INSERT INTO hotel.annexe_passages
SELECT LEVEL, 401 + MOD(LEVEL, 6), TRUNC(SYSDATE) - LEVEL / 100,
       RPAD('reprise de l''ancien cahier', 90, '.')
FROM dual CONNECT BY LEVEL <= 40000;
```

La table `annexe_passages` a donc quatre colonnes : `passage_id`, `chambre_id`, `entree` (une date) et `remarque` (cent caractères).

::: info
Pour provoquer vous-même la panne de l'étape 7, ouvrez deux fenêtres SQL\*Plus avec `hotel/hotel`. Dans la première, `UPDATE hotel.annexe_chambres SET prix_nuit = 129;` sans rien valider. Dans la seconde, passez la cabane 403 à 139 euros. Puis oubliez que c'est vous.
:::

Prenez votre temps, relisez les chapitres si besoin : un administrateur qui consulte sa documentation n'est pas un mauvais administrateur, c'est un administrateur qui dort bien. À tout à l'heure !

### Correction

#### 1. L'état des lieux

{{step:ch16-etat}}

Tous les tablespaces sont en ligne. Si vous avez trouvé des erreurs récentes dans le journal, demandez-vous seulement si vous les connaissez déjà : nous en avons provoqué quelques-unes exprès dans les chapitres précédents.

Pourquoi commencer par là ? Parce que si quelque chose ne marche pas ce soir, vous saurez dire si c'était déjà le cas ce matin.

#### 2. La place

{{step:ch16-tablespace}}

Un tablespace à part, c'est la possibilité de sauvegarder l'annexe, de la déplacer ou de la mettre hors ligne sans déranger l'hôtel. Et deux garde-fous : le fichier s'arrêtera à 100 Mo, et le compte `hotel` à 50.

#### 3. Les tables

{{step:ch16-tables}}

`USING INDEX TABLESPACE` range l'index de la clé primaire où on le veut. Sans cette précision, il suivrait le tablespace par défaut du compte.

#### 4. Le cahier

{{step:ch16-charger}}

{{step:ch16-place}}

Le fichier était né à 5 Mo, et le voilà qui a pris une marche de plus : `AUTOEXTEND` a fait son travail pendant le chargement, sans que personne s'en aperçoive. L'index, lui, n'apparaît pas dans la liste : il porte un nom généré, `SYS_C` suivi d'un numéro.

::: question
Et si le fichier avait été fixe ?
:::

Vous auriez reçu un `ORA-01653` au milieu du chargement, et les 40 000 lignes auraient été annulées. C'est la panne du chapitre 9.

#### 5. La porte d'entrée

{{step:ch16-service}}

{{step:ch16-connexion}}

Karim entre par le service `annexe` et compte ses six cabanes. Notez qu'il n'a pas fallu toucher au listener : l'instance l'a prévenu elle-même.

::: warning
Un service démarré ainsi ne revient pas tout seul après un redémarrage de la base. Il faut le relancer avec `DBMS_SERVICE.START_SERVICE`. Notez-le dans la procédure de redémarrage de l'hôtel.
:::

#### 6. Le relevé de cinq heures

{{step:ch16-job}}

{{step:ch16-job-essai}}

Cent passages la veille. L'essai immédiat prouve que la procédure marche **et** qu'elle a les droits nécessaires. Les deux raisons qui, sinon, vous auraient réveillé à cinq heures.

#### 7. La panne

{{step:ch16-panne-karim}}

{{step:ch16-panne-lucie}}

Un sablier. Le réflexe : ni redémarrer, ni accuser le réseau. On demande à la base qui attend qui.

{{step:ch16-diagnostic}}

Tout est là. La session bloquante est `INACTIVE` depuis un bon moment : quelqu'un a voulu passer **toutes** les cabanes à 129 euros (regardez, il manquait un `WHERE`…) et n'a jamais validé. Dans la vraie vie, vous téléphonez. Ici, c'est vous, et vous vous donnez l'autorisation :

{{step:ch16-remede}}

Dans l'autre fenêtre, le sablier disparaît :

{{step:ch16-libre}}

La 403 est à 139 euros. Et la 402 est restée à 119 : la modification sans `WHERE` a été annulée avec sa session. Tout le monde l'a échappé belle.

#### 8. Le rapport

{{step:ch16-rapport}}

`UNION ALL` empile les résultats de plusieurs requêtes, pourvu qu'elles aient le même nombre de colonnes et des types compatibles ; d'où les `TO_CHAR` autour des nombres.

Vous pouvez éteindre la lumière du bureau. Au bord de l'étang, les premiers clients posent leurs valises.

### Pour aller plus loin

- Transformez le rapport en script, `controle_annexe.sql`, et rangez-le à côté de `ronde.sh`.
- Planifiez une vérification qui insère dans une table le nombre de sessions bloquées toutes les cinq minutes. Au bout d'une semaine, vous saurez à quelle heure l'hôtel se bloque.
- Écrivez la procédure de démontage de l'annexe, au cas où : arrêter le service, supprimer le job, puis le tablespace. Dans quel ordre ?

### En résumé

- On relève l'état des lieux **avant** d'intervenir.
- Un nouveau besoin = son tablespace, son quota, son service, ses tâches.
- Tout ce qui est automatique s'essaie à la main le jour même.
- Une lenteur soudaine et totale est, une fois sur deux, un verrou.

Vous savez maintenant faire tourner une base. Dans la partie suivante, vous allez apprendre à la faire tourner **vite**.
