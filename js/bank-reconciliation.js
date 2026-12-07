import * as db from './database.js';
import { esc, toast } from './ui.js';
import { fmtMAD, fmtDate } from './invoice-logic.js';
import { parseCSV, toCSV, download } from './csv.js';

const round = n => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const get = async key => (await db.get('settings', key))?.value || [];
const save = async (key, value) => db.put('settings', { key, value });
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
function parseDate(v) {
  const s=String(v||'').trim(); if(/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  let m=s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/); if(m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  const d=new Date(s); return Number.isNaN(d.getTime())?'':d.toISOString().slice(0,10);
}
function amount(v) { let s=String(v??'').trim().replace(/\s/g,'').replace(/[\u00a0]/g,'').replace(/[DHMAD]/gi,''); if(s.includes(',')&&s.includes('.')) s=s.lastIndexOf(',')>s.lastIndexOf('.')?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,''); else s=s.replace(',','.'); const n=Number(s); return Number.isFinite(n)?round(n):NaN; }
function header(row, names) { const keys=Object.keys(row); return keys.find(k=>names.includes(norm(k))); }
function parseRows(text) {
  const rows=parseCSV(text); if(!rows.length) throw new Error('Le fichier CSV est vide ou illisible.');
  const first=rows[0], dateKey=header(first,['date','datedoperation','dateoperation','datecomptable','datevaleur']), labelKey=header(first,['libelle','label','description','motif','operation','transaction','details']), amountKey=header(first,['montant','amount','montantdh','montantmad','valeur']);
  const debitKey=header(first,['debit','debitdh','debitmad']), creditKey=header(first,['credit','creditdh','creditmad']);
  if(!dateKey || !labelKey || (!amountKey && !debitKey && !creditKey)) throw new Error('Colonnes requises : Date, Libellé, et Montant (ou Débit + Crédit).');
  return rows.map((r,i)=>{const date=parseDate(r[dateKey]); let value=amountKey?amount(r[amountKey]):round((amount(r[creditKey]||0)||0)-(amount(r[debitKey]||0)||0)); if(!date||!Number.isFinite(value)||Math.abs(value)<0.0001) return null; return {id:`bank-${Date.now()}-${i}-${Math.random().toString(36).slice(2,7)}`,date,label:String(r[labelKey]||'').trim(),amount:round(value),matchedEntryId:'',importedAt:new Date().toISOString()};}).filter(Boolean);
}
function entryBankValue(entry, account) { let total=0; for(const l of entry.lines||[]) if(String(l.account)===String(account)) total+=Number(l.debit||0)-Number(l.credit||0); return round(total); }
export async function renderBankReconciliation(root, entries, mapping) {
  const old=root.querySelector('#bank-reconciliation'); if(old) old.remove();
  const account=mapping.bank||'5141';
  root.insertAdjacentHTML('beforeend', `<section class="card" id="bank-reconciliation"><details open><summary><b>Rapprochement bancaire</b></summary>
    <p style="font-size:13px;color:var(--muted)">Importez le relevé bancaire au format CSV. Montant positif = entrée sur le compte bancaire (crédit du relevé), montant négatif = sortie. La comparaison ne modifie jamais les écritures comptables.</p>
    <div class="fg" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));align-items:end">
      <div><label for="br-account">Compte bancaire à rapprocher</label><input id="br-account" value="${esc(account)}" inputmode="numeric"></div>
      <div><label for="br-file">Relevé bancaire CSV</label><input id="br-file" type="file" accept=".csv,text/csv"></div>
      <div><button class="btn p" id="br-import">Importer le relevé</button></div>
      <div><button class="btn" id="br-export">Exporter le rapprochement CSV</button></div>
    </div>
    <div id="br-stats"></div><div id="br-list"></div>
  </details></section>`);
  const zone=root.querySelector('#bank-reconciliation'), $=id=>zone.querySelector('#'+id);
  let batches=await get('accounting_bank_reconciliations');
  const all=()=>batches.flatMap(b=>b.rows.map(r=>({...r,batchId:b.id,batchName:b.name,batchAccount:b.account||'5141'})));
  const draw=()=>{
    const rows=all(), matched=rows.filter(r=>r.matchedEntryId), unmatched=rows.filter(r=>!r.matchedEntryId);
    $('br-stats').innerHTML=`<div class="stats"><div class="stat"><b>${rows.length}</b><span>Lignes importées</span></div><div class="stat"><b>${matched.length}</b><span>Rapprochées</span></div><div class="stat"><b>${unmatched.length}</b><span>À rapprocher</span></div><div class="stat"><b>${fmtMAD(rows.reduce((s,r)=>s+r.amount,0))} DH</b><span>Solde net du relevé</span></div></div>`;
    if(!rows.length){$('br-list').innerHTML='<p class="empty">Aucun relevé importé. Importez un fichier CSV pour commencer.</p>';return;}
    $('br-list').innerHTML=`<div class="tw"><table style="min-width:1050px"><thead><tr><th>Date relevé</th><th>Libellé bancaire</th><th style="text-align:right">Montant</th><th>Écriture proposée / liée</th><th>État</th><th>Action</th></tr></thead><tbody>${rows.map(r=>{
      const linked=bankEntries.find(e=>e.id===r.matchedEntryId);
      const bankEntries=entries.filter(e=>e.journal==='BQ' && e.lines?.some(l=>String(l.account)===String(r.batchAccount)));
      const candidates=bankEntries.filter(e=>{if(e.id===r.matchedEntryId)return true;if(rows.some(x=>x.matchedEntryId===e.id))return false;const diff=Math.abs((new Date(e.date+'T00:00:00')-new Date(r.date+'T00:00:00'))/86400000);return Math.abs(entryBankValue(e,r.batchAccount)-r.amount)<0.011&&diff<=5;}).sort((a,b)=>Math.abs(new Date(a.date)-new Date(r.date))-Math.abs(new Date(b.date)-new Date(r.date)));
      const options=candidates.map(e=>`<option value="${esc(e.id)}" ${r.matchedEntryId===e.id?'selected':''}>${fmtDate(e.date)} · ${esc(e.sourceNumber||e.description||e.id)} · ${fmtMAD(entryBankValue(e,r.batchAccount))} DH (${e.status==='validée'?'Validée':'Brouillon'})</option>`).join('');
      return `<tr><td>${fmtDate(r.date)}</td><td>${esc(r.label)}</td><td style="text-align:right"><b>${fmtMAD(r.amount)} DH</b></td><td>${linked?`${fmtDate(linked.date)} · ${esc(linked.sourceNumber||linked.description||linked.id)}`:`<select data-match-select="${esc(r.id)}" style="min-width:260px"><option value="">— Choisir une écriture bancaire —</option>${options}</select>`}</td><td>${linked?'<b style="color:var(--success,#16834a)">Rapprochée</b>':'À rapprocher'}</td><td>${linked?`<button class="btn s" data-unmatch="${esc(r.id)}">Annuler</button>`:`<button class="btn s p" data-match="${esc(r.id)}" ${candidates.length?'':'disabled'}>Rapprocher</button>`}</td></tr>`;
    }).join('')}</tbody></table></div><p style="font-size:12px;color:var(--muted)">Les propositions automatiques exigent le même montant et une date à ±5 jours. Vous pouvez sélectionner manuellement une autre écriture bancaire disponible.</p>`;
  };
  $('br-import').onclick=async()=>{const f=$('br-file').files?.[0];if(!f)return toast('Choisissez un fichier CSV.',true);try{const parsed=parseRows(await f.text());if(!parsed.length)return toast('Aucune ligne exploitable trouvée dans le CSV.',true);const sig=parsed.map(r=>`${r.date}|${r.label}|${r.amount}`).join('\n');if(batches.some(b=>b.signature===sig))return toast('Ce relevé semble déjà avoir été importé.',true);batches.push({id:`batch-${Date.now()}`,name:f.name,account:$('br-account').value.trim()||'5141',signature:sig,importedAt:new Date().toISOString(),rows:parsed});await save('accounting_bank_reconciliations',batches);toast(`${parsed.length} ligne(s) importée(s).`);draw();}catch(e){toast(e.message||'Erreur pendant la lecture du CSV.',true);}};
  $('br-list').addEventListener('click',async e=>{const b=e.target.closest('[data-match],[data-unmatch]');if(!b)return;const id=b.dataset.match||b.dataset.unmatch;const rowBatch=batches.find(x=>x.rows.some(r=>r.id===id));if(!rowBatch)return;const row=rowBatch.rows.find(r=>r.id===id);if(b.dataset.unmatch){row.matchedEntryId='';}else{const select=$(`select[data-match-select="${CSS.escape(id)}"]`);const entryId=select?.value;if(!entryId)return toast('Choisissez une écriture bancaire.',true);const used=all().some(r=>r.matchedEntryId===entryId);if(used)return toast('Cette écriture est déjà rapprochée.',true);row.matchedEntryId=entryId;row.matchedAt=new Date().toISOString();}await save('accounting_bank_reconciliations',batches);draw();});
  $('br-export').onclick=()=>{const rows=all();if(!rows.length)return toast('Aucune donnée à exporter.',true);download('rapprochement-bancaire.csv',toCSV(rows.map(r=>({date:r.date,libelle:r.label,montant:r.amount.toFixed(2),statut:r.matchedEntryId?'Rapprochée':'À rapprocher',ecriture:r.matchedEntryId||'',releve:r.batchName})),[{key:'date',label:'Date'},{key:'libelle',label:'Libellé bancaire'},{key:'montant',label:'Montant'},{key:'statut',label:'Statut'},{key:'ecriture',label:'ID écriture'},{key:'releve',label:'Fichier relevé'}]));};
  draw();
}
