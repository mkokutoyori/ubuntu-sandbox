## Passer l'emprunteur aux rayons X

Un analyste actions demande : « jusqu'où cela peut-il monter ? » Un analyste crédit demande : « comment cela peut-il **finir** ? » Il est payé pour être pessimiste.

### Un État

Un État n'a pas de clients : il a des contribuables. On ne saisit pas un palais présidentiel. L'**immunité souveraine** limite les recours. On évalue donc sa **capacité** et sa **volonté** de payer.

**Qualitatif** :

- **institutions et politique** : justice, stabilité, historique de paiement. Celui qui a déjà fait défaut recommence plus volontiers ;
- **flexibilité économique** : population, croissance, diversité ;
- **flexibilité budgétaire** (*fiscal flexibility*) : capacité à lever l'impôt et à couper des dépenses ;
- **efficacité monétaire** : banque centrale indépendante, changes ;
- **position extérieure** : **monnaie de réserve** ou non, dette en devises, accès au marché.

**Quantitatif** : dette ÷ PIB, intérêts ÷ recettes, déficit ÷ PIB, réserves de change ÷ dette à court terme, balance courante.

Une monnaie de réserve est un super-pouvoir : on emprunte dans sa propre monnaie, et le monde en redemande.

**Les collectivités** : *general obligation* → économie locale, revenus, dette par habitant, pensions promises. *Revenue bond* → comme un projet : le **ratio de couverture du service de la dette** (*debt service coverage ratio*, DSCR), revenu net du projet ÷ (intérêts + principal de l'année). Il doit dépasser 1, avec de la marge.

### Une entreprise : les qualités

- le **modèle économique** : stabilité des flux ;
- le **secteur** et la concurrence : Porter, encore ;
- le **risque d'affaires** (*business risk*) : marges, coûts fixes ;
- la **gouvernance** : clauses honorées ? comptes francs ? prêteurs déjà maltraités pour favoriser les actionnaires ?

### Une entreprise : les chiffres

| Question | Ratio | Merisier | Meilleur si… |
|----------|-------|:---:|:---:|
| Rentable ? | EBITDA ÷ ventes | {{= 17.5 ; 1}} % | haut |
| Couvre ses intérêts ? | EBIT ÷ intérêts | {{= 5 ; 1}} | haut |
| | EBITDA ÷ intérêts | {{= 7 ; 1}} | haut |
| Trop endettée ? | dette ÷ EBITDA | {{= 80/35 ; 1}} | **bas** |
| | dette ÷ capital total | {{= 80/149*100 ; 0}} % | **bas** |
| Rembourse avec ses flux ? | CFO avant variation du BFR ÷ dette (*FFO to debt*) | {{= 25/80*100 ; 0}} % | haut |
| | le même, dividendes déduits ÷ dette (*RCF to debt*) | {{= 19/80*100 ; 0}} % | haut |
| | FCF après dividendes ÷ dette | négatif | haut |

(Résultat net 15 + amortissement 10 = 25 de flux avant variation du fonds de roulement ; moins 6 de dividendes, il reste 19.)

{{let fcfd = 21-21-6}}
Le dernier : 21 − 21 − 6 = **−6**. Merisier verse des dividendes qu'elle ne gagne pas en argent liquide. Pour un prêteur, c'est une alarme jaune. Une fois l'usine terminée, il faudra que cela change.

À ajouter : la dette cachée. Locations, déficit de pension (4 millions, chapitre 34), garanties.

### L'ordre de la file

En cas de faillite, tout le monde ne passe pas en même temps.

1. garantie de **premier** rang (*first lien*) ;
2. garantie de **second** rang (*second lien*) ;
3. **senior non garantie** (*senior unsecured*) ;
4. **senior subordonnée** ;
5. **subordonnée** (*subordinated*) ;
6. **junior subordonnée** ;
7. actions de préférence, puis ordinaires.

Au sein d'un même rang, on partage au **prorata** (*pari passu*). La règle selon laquelle chaque rang doit être payé en entier avant le suivant s'appelle la **priorité absolue** (*absolute priority*). En pratique, on négocie, et les juniors obtiennent parfois quelques miettes.

Exemple. Une société liquidée vaut 100. Dettes : 60 garanties (le gage vaut 45), 80 senior non garanties, 40 subordonnées.

{{let un = 55/95}}
- Les garantis prennent le gage : 45. Il leur manque 15, qui rejoignent les senior non garantis.
- Restent 55 pour 80 + 15 = 95 de créances : **{{= un*100 ; 1}} %**.
- Garantis : (45 + 15 × {{= un*100 ; 1}} %) ÷ 60 = **{{= (45+15*un)/60*100 ; 1}} %**. Subordonnés : **0**.

Même entreprise, même défaut : 89 % pour les uns, zéro pour les autres. D'où des notes différentes par émission. L'écart est petit chez les très bien notés (le défaut est improbable), et large chez les fragiles.

Une filiale peut poser un piège : la **subordination structurelle** (*structural subordination*). La dette de la société **mère** passe après celle de la **filiale** qui possède les usines.

### À l'examen

{{drill:ch068}}

::: summary
- État : capacité **et volonté**. Institutions, économie, budget, monnaie, extérieur. Monnaie de réserve = force.
- *Revenue bond* : DSCR > 1.
- Entreprise : couverture (haut), levier (bas), flux ÷ dette (haut).
- Ordre : *first lien*, *second lien*, senior, subordonnée, actions.
- *Notching* : plus marqué pour les emprunteurs fragiles. Dette de la mère : **structurellement** subordonnée.
:::
