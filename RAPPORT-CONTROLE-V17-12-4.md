# Rapport de contrôle — v17.12.4

## Liaison fournisseur dans les charges
- Le formulaire « Nouvelle charge » propose désormais une liste déroulante des fournisseurs déjà enregistrés.
- La sélection enregistre le véritable `supplierId` ainsi que le nom du fournisseur comme libellé historique.
- Si aucun fournisseur n'est sélectionné, l'utilisateur peut saisir un autre bénéficiaire librement.
- Les charges liées à un fournisseur sont reconnues par les contrôles existants de suppression : la fiche fournisseur ne peut pas être supprimée tant qu'une pièce lui est liée.
- Le journal des écritures retrouve le fournisseur par son identifiant pour les libellés d'achat et de règlement.
- Les anciennes charges sans `supplierId` restent compatibles et conservent leur bénéficiaire saisi.
- La section Aide a été mise à jour.

## Contrôles techniques
- `node --check` sur tous les fichiers JavaScript : réussi.
- Archive ZIP : à vérifier après génération.
- Aucun SQL requis : données conservées dans les stores `settings` existants.
- Aucun test navigateur/Supabase E2E effectué.
