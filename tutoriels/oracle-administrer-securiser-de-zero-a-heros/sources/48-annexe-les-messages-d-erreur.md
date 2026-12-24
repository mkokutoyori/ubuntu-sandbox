## Annexe C : les messages d'erreur que vous rencontrerez

Un message d'erreur n'est pas une insulte. C'est la base qui vous aide, avec le peu de tact dont elle dispose. **Lisez le numéro, puis cherchez-le ici.** S'il n'y est pas, `oerr ora <numéro>` sur le serveur vous dira l'essentiel (14).

### Se connecter

| Le message | Ce qu'il veut dire | Par où commencer | Chap. |
|---------|----------------|----------------|----|
| `ORA-01017` | nom ou mot de passe refusé, sans dire lequel | la casse, puis `DBA_USERS` | 24 |
| `ORA-01034` | l'instance n'est pas démarrée | `STARTUP`, ou un `ORACLE_SID` faux | 6 |
| `ORA-12154` | le client ne connaît pas cet alias | `tnsnames.ora` | 12 |
| `ORA-12541` | personne n'écoute à cette adresse | `lsnrctl status` | 12 |
| `ORA-12514` | le listener ne connaît pas ce service | la base est-elle ouverte et inscrite ? | 12 |
| `ORA-12537` | on vous a raccroché au nez | les listes du `sqlnet.ora` du serveur | 37, 38 |
| `ORA-12547` | pareil, avant même la conversation | `listener.log` | 37 |
| `ORA-12660` | l'un refuse le chiffrement que l'autre exige | `REJECTED` face à `REQUIRED` | 38 |
| `ORA-12650` | aucun algorithme en commun | les listes `_TYPES_` | 38 |

### Démarrer et régler

| Le message | Ce qu'il veut dire | Par où commencer | Chap. |
|---------|----------------|----------------|----|
| `ORA-01078` | aucun fichier de paramètres lisible | `$ORACLE_HOME/dbs` | 8 |
| `ORA-01219` | la base est montée, pas ouverte | `ALTER DATABASE OPEN` | 6 |
| `ORA-02095` | ce paramètre ne se change pas à chaud | `SCOPE = SPFILE`, puis redémarrer | 8 |
| `ORA-00823` | la mémoire demandée dépasse le maximum | repartir d'un PFILE corrigé | 8 |
| `ORA-00600`, `ORA-07445` | Oracle est tombé sur un cas qu'il ne comprend pas | l'incident dans `adrci`, puis le support | 14 |

### Manquer de place

| Le message | Ce qu'il veut dire | Par où commencer | Chap. |
|---------|----------------|----------------|----|
| `ORA-01653` | la table ne peut plus grandir | agrandir le tablespace | 9 |
| `ORA-01652` | le temporaire est plein | la requête qui trie trop | 11 |
| `ORA-01950` | ce compte n'a pas de quota ici | `ALTER USER … QUOTA` | 9 |
| `ORA-01555` | l'ancienne version a été recouverte | une requête trop longue, un UNDO trop court | 11 |
| `ORA-01549` | on ne supprime pas un tablespace plein | `INCLUDING CONTENTS` | 9 |

### Travailler à plusieurs

| Le message | Ce qu'il veut dire | Par où commencer | Chap. |
|---------|----------------|----------------|----|
| `ORA-00054` | la ligne ou la table est prise | `DBA_WAITERS` | 13 |
| `ORA-30006` | vous avez attendu, elle l'est toujours | pareil | 13 |
| `ORA-00060` | deux sessions s'attendent l'une l'autre | l'ordre des mises à jour dans l'application | 13 |
| `ORA-01502` | un index est hors service | `ALTER INDEX … REBUILD` | 10 |

### Ne pas avoir le droit

| Le message | Ce qu'il veut dire | Par où commencer | Chap. |
|---------|----------------|----------------|----|
| `ORA-00942` | la table n'existe pas… **ou** vous n'avez aucun droit dessus | `DBA_TAB_PRIVS` | 26 |
| `ORA-01031` | elle existe, mais ce geste-là vous est interdit | `DBA_TAB_PRIVS` | 26 |
| `ORA-01402` | la vue refuse une ligne qu'elle ne montrerait pas | `WITH CHECK OPTION` | 31 |
| `ORA-28113` | le filtre d'une politique est mal écrit | la fonction de la politique | 32 |
| `ORA-28094` | ce calcul est impossible sur une colonne masquée | faire le calcul ailleurs | 33 |
| `ORA-28081` | un compte masqué ne peut pas recopier ces données | `EXEMPT REDACTION POLICY`, avec prudence | 33 |
| `ORA-28365` | le coffre des clés est fermé | `ADMINISTER KEY MANAGEMENT … OPEN` | 34 |
| `ORA-44003` | ce texte n'est pas un nom d'objet | bonne nouvelle, c'est une injection évitée | 35 |
| `ORA-28144` | la procédure d'alarme d'un audit fin a échoué | la procédure, sinon plus rien ne se lit | 42 |

::: remember
**Quand plusieurs messages s'empilent, commencez par le premier `ORA-` qui parle de votre problème.** Les `ORA-06512` qui suivent ne sont pas des erreurs : ils disent seulement *à quelle ligne* du programme on se trouvait.
:::
