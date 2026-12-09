'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const multi=fs.readFileSync('integrations/multi-google-sheets/Code.gs','utf8');
const meta=fs.readFileSync('integrations/meta-google-sheets/Code.gs','utf8');
const ui=fs.readFileSync('greenrich-sheet-manager.js','utf8');
for(const [name,s] of [['multi-sheet',multi],['meta-sheet',meta]]){
 assert(s.includes("ScriptApp.newTrigger('greenrichSyncNow').timeBased().everyMinutes(1).create()"),name+' requires a one-minute Google-owned time trigger');
 assert(s.includes('LockService.getScriptLock()'),name+' prevents concurrent runs within one project');
 assert(s.includes("function greenrichSyncNow()"),name+' must have an independent worker');
}
assert(multi.includes("greenrichRpc_('gr_sheet_sync_batch'"),'Multi-sheet worker must insert new leads by RPC');
assert(meta.includes("greenrichPost_(rows)"),'Legacy worker must import new leads');
assert(!ui.includes('st.refreshTimer=setInterval('),'Sheet settings screen must not auto-redraw');
console.log('PASS 1-minute Google Apps Script lead import independent of CRM page refresh');
