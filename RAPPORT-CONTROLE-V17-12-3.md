# Rapport de contrôle — v17.12.3

## Objet
Plan comptable configurable et sélection des comptes personnalisés dans les achats et charges.

## Modifications
- Comptes personnalisés conservés dans `settings` sous `accounting_chart_custom`.
- Ajout depuis le Journal des écritures : code numérique de 3 à 8 chiffres, classe 1 à 7, intitulé obligatoire.
- Les comptes personnalisés sont visibles dans le plan et peuvent être utilisés dans les formulaires d'achat et de charge après actualisation.
- Suppression bloquée si un compte est déjà utilisé dans une écriture ou une pièce.
- Aide mise à jour. Le compte 61455 — Frais de téléphone est conservé.

## Compatibilité et sécurité
- Aucun SQL requis ; utilisation du store `settings` existant, synchronisé et sauvegardé.
- Aucune table, donnée client, souscription ou entrée d'essai supprimée.
- Les comptes de base restent proposés ; les comptes personnalisés sont additionnels.

## Vérifications
- Syntaxe JavaScript vérifiée avec `node --check`.
- Archive vérifiée avec `unzip -t`.
- Pas de test navigateur / Supabase E2E effectué.

## Limite
Ce mécanisme permet d'étendre le plan utilisé par l'application ; il ne constitue pas à lui seul un PCGE exhaustif ou certifié. La codification et l'imputation doivent être validées avec le comptable de l'entreprise.
