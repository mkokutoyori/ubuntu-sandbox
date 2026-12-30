## TP : les outils

Seize questions, **28 minutes**. Le piège de ce domaine, surtout si vous êtes informaticien : la réponse la plus **technique** est rarement la bonne. L'examen veut savoir si l'outil est **adapté au risque, testé, expliqué et gouverné**.

### Les questions

::: exam-question
**Question 1.** A field labeled "country" contains FR, FRA, France, and "to be completed". Which data quality dimension fails first when systems try to group customers?

**A.** Availability\
**B.** Scalability\
**C.** Confidentiality\
**D.** Consistency
:::

::: exam-question
**Question 2.** What does data lineage show?

**A.** How fast the monitoring software displays each alert\
**B.** How many generations of customers a family bank has served\
**C.** Where data come from and how they change along the way\
**D.** Which employees have the longest experience in the data team
:::

::: exam-question
**Question 3.** Three duplicate profiles exist for one customer. What is the main monitoring risk?

**A.** The sanctions lists will need to be published again.\
**B.** Activity is split, so unusual totals may go unnoticed.\
**C.** The customer will receive three birthday messages.\
**D.** The bank will have to pay deposit insurance three times.
:::

::: exam-question
**Question 4.** Which TWO measures improve the reliability of sanctions screening? (Choose two.)

**A.** Requiring an exact match on every character of the name\
**B.** Loading list updates promptly and rescreening the customer base\
**C.** Screening customers only once, at account opening\
**D.** Testing the tool with deliberately altered names
:::

::: exam-question
**Question 5.** Why is payment screening done in real time?

**A.** Once executed, a payment is hard to recover.\
**B.** Monitoring systems cannot store historical transactions.\
**C.** Sanctions lists are valid for only a few seconds.\
**D.** Customers enjoy watching the progress of their payments.
:::

::: exam-question
**Question 6.** What is the main danger of a "good guy" list of cleared customers?

**A.** It is prohibited by the FATF in all circumstances.\
**B.** It increases the number of alerts for each customer.\
**C.** It may become outdated and hide a new true match.\
**D.** It makes the bank's customers feel unfairly favored.
:::

::: exam-question
**Question 7.** Which is an example of a behavioral monitoring approach?

**A.** Refusing to open an account without a passport\
**B.** Alerting on a break in the customer's pattern\
**C.** Alerting on every cash deposit above EUR 10,000\
**D.** Comparing the customer's name with a sanctions list
:::

::: exam-question
**Question 8.** A below-the-line test finds several suspicious cases just under a threshold. What does this indicate?

**A.** The scenario generates too many alerts.\
**B.** The analysts should stop testing the scenario.\
**C.** The threshold is probably too low.\
**D.** The threshold is probably too high.
:::

::: exam-question
**Question 9.** Why segment customers before setting thresholds?

**A.** Normal activity differs between customer types.\
**B.** Segments allow the bank to stop monitoring individuals.\
**C.** Regulators require exactly twelve segments in every bank.\
**D.** Segmentation removes the need for any human analyst.
:::

::: exam-question
**Question 10.** Which use of open-source research is most appropriate?

**A.** Creating a false profile to befriend the customer online\
**B.** Guessing the customer's e-mail password to read messages\
**C.** Saving a public registry extract with its source and date\
**D.** Copying a rumor from a forum as an established fact
:::

::: exam-question
**Question 11.** An analysis shows that 60 companies share one address. What should be checked first?

**A.** Whether it is a business center or a company service provider\
**B.** Whether all 60 companies can be closed on the same day\
**C.** Whether the street has enough parking for 60 directors\
**D.** Whether the address should be deleted from the database
:::

::: exam-question
**Question 12.** Which attack is liveness detection designed to stop?

**A.** Registration of a shell company with a nominee director\
**B.** Theft of the bank's encryption keys by an insider\
**C.** Structuring of cash deposits across several branches\
**D.** Presentation of a replayed video or a synthetic face
:::

::: exam-question
**Question 13.** Which pair represents two different authentication factors?

**A.** A password and a fingerprint\
**B.** A password and a secret question\
**C.** A phone and a smart card\
**D.** A fingerprint and a face scan
:::

::: exam-question
**Question 14.** What is model drift?

**A.** Illegal export of a model to a sanctioned country\
**B.** Loss of performance as behavior changes\
**C.** Deliberate falsification of results by the vendor\
**D.** Transfer of the model from one server to another
:::

::: exam-question
**Question 15.** An analyst pastes a suspicious activity report into a public AI chatbot to improve its style. What is the main problem?

**A.** The chatbot may use a more elegant style than the analyst.\
**B.** Confidential information has left the bank's control.\
**C.** The report will be too short for the FIU's standards.\
**D.** The chatbot becomes an obliged entity under FATF rules.
:::

::: exam-question
**Question 16.** What is the difference between robotic process automation and machine learning?

**A.** RPA requires physical robots; machine learning requires a laboratory.\
**B.** RPA is always supervised; machine learning is never supervised.\
**C.** RPA follows fixed instructions; machine learning derives patterns from data.\
**D.** RPA explains its decisions; machine learning is prohibited in banking.
:::

### Correction !

::: exam-answer
**Question 1, answer D** *(D1)*. La même réalité est écrite de plusieurs façons.

**A** : Le champ est bien accessible.\
**B** : C'est une propriété du système, pas de la donnée.\
**C** : Personne n'a accédé indûment aux données.
:::

::: exam-answer
**Question 2, answer C** *(D1)*. La carte du trajet, de la source à l'outil.

**A** : C'est une mesure de performance.\
**B** : Le mot « lignée » trompe : il s'agit des données.\
**D** : Sans rapport.
:::

::: exam-answer
**Question 3, answer B** *(D1)*. Trois petites courbes au lieu d'une grande.

**A** : Les listes ne dépendent pas de vos doublons.\
**C** : Gênant, mais ce n'est pas le risque.\
**D** : Ce n'est pas la question posée.
:::

::: exam-answer
**Question 4, answers B and D** *(D2)*.

**B** : Une liste ancienne ne protège pas.\
**D** : On vérifie qu'il voit à travers les déguisements.

**A** : La moindre variante passerait.\
**C** : Une désignation peut survenir demain.
:::

::: exam-answer
**Question 5, answer A** *(D2)*. Il faut arrêter avant, pas constater après.

**B** : Elles le font très bien.\
**C** : Elles durent jusqu'à leur modification.\
**D** : Ce n'est pas le motif.
:::

::: exam-answer
**Question 6, answer C** *(D2)*. Le client ou la liste officielle peut changer.

**A** : Aucune interdiction générale.\
**B** : Elle les réduit.\
**D** : Ils n'en savent rien.
:::

::: exam-answer
**Question 7, answer B** *(D3)*. On compare le client à lui-même.

**A** : C'est un contrôle à l'entrée.\
**C** : C'est une règle à seuil fixe.\
**D** : C'est du filtrage.
:::

::: exam-answer
**Question 8, answer D** *(D3)*. Des cas utiles échappent à la règle.

**A** : Le test montre ce qu'on manque, pas ce qu'on produit.\
**B** : Le test vient de prouver son utilité.\
**C** : On trouverait alors surtout du bruit au-dessus.
:::

::: exam-answer
**Question 9, answer A** *(D3)*. Une compagnie aérienne n'est pas un étudiant.

**B** : Tous les segments restent surveillés.\
**C** : Aucun nombre n'est imposé.\
**D** : Les alertes sont toujours examinées.
:::

::: exam-answer
**Question 10, answer C** *(D4)*. Public, traçable, vérifiable.

**A** : Tromperie, souvent illégale, et risque d'alerter.\
**B** : C'est un délit.\
**D** : Une rumeur se recoupe.
:::

::: exam-answer
**Question 11, answer A** *(D4)*. Une explication banale existe peut-être ; elle change le poids du lien.

**B** : On n'agit pas avant de comprendre.\
**C** : Amusant, sans intérêt.\
**D** : Il s'agit d'une information utile.
:::

::: exam-answer
**Question 12, answer D** *(D5)*. Elle vérifie qu'une vraie personne est présente.

**A** : Affaire de bénéficiaire effectif.\
**B** : C'est la sécurité informatique interne qui s'en charge.\
**C** : Affaire de surveillance.
:::

::: exam-answer
**Question 13, answer A** *(D5)*. Ce que je sais, ce que je suis.

**B** : Deux choses que je sais.\
**C** : Deux choses que j'ai.\
**D** : Deux choses que je suis.
:::

::: exam-answer
**Question 14, answer B** *(D6)*. Le modèle reste le même, pas le monde.

**A** : Le terme n'a pas ce sens.\
**C** : Ce serait une fraude.\
**D** : Une opération technique sans effet statistique.
:::

::: exam-answer
**Question 15, answer B** *(D6)*. L'existence et le contenu d'une déclaration sont confidentiels.

**A** : Ce n'est pas un risque.\
**C** : La longueur n'est pas le sujet.\
**D** : Aucune règle ne prévoit cela.
:::

::: exam-answer
**Question 16, answer C** *(D6)*. L'un répète, l'autre apprend.

**A** : Ce sont des logiciels dans les deux cas.\
**B** : L'apprentissage peut être supervisé ou non.\
**D** : Aucune interdiction générale de l'apprentissage automatique.
:::

### Votre score

| Bonnes réponses | Ce que cela veut dire |
|:-:|---|
| 14 à 16 | Domaine acquis. |
| 11 à 13 | Relisez les réglages de seuil, chapitres 38 et 39. |
| 7 à 10 | Refaites tourner les programmes Python en changeant les valeurs : rien n'apprend mieux. |
| moins de 7 | Reprenez la partie dans l'ordre, sans vous presser. |
