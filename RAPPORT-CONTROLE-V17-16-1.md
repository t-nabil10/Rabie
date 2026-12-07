# Rapport de contrôle — Facturation v17.16.1

## Améliorations
- Formulaire contextuel selon la nature de l'opération de fin d'exercice.
- Amortissements : saisie de l'immobilisation, date d'acquisition et de mise en service, valeur d'origine, durée et cumul antérieur ; calcul indicatif de l'annuité linéaire au prorata temporis, plafonné à la valeur nette restante.
- Stocks : saisie stock initial/final et calcul de l'écart absolu ; le sens et les comptes doivent être choisis selon la nature du stock.
- CCA/PCA : estimation de la part postérieure à la clôture au prorata des jours couverts.
- Provisions, FNP et FAE : champs dédiés pour la justification et le montant documenté.
- Aide mise à jour ; version et cache service worker incrémentés.

## Limites à connaître
- Les comptes débit/crédit restent à sélectionner et vérifier selon le PCGE réellement utilisé.
- Le calcul d'amortissement proposé est linéaire uniquement et ne remplace pas le tableau d'amortissement validé.
- L'écart de stock ne détermine pas seul le sens de l'écriture ; il faut choisir les comptes et le sens adaptés.
- Les provisions, FNP et FAE ne sont pas estimées automatiquement.
- Pas de clôture/réouverture d'exercice, ni d'écritures automatiques complexes multi-lignes.

## Contrôles techniques
- À compléter après exécution des contrôles de syntaxe, intégrité ZIP et tests de calculs unitaires.
