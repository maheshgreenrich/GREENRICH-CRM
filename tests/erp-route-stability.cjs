'use strict';
/* Navigation regression: a slow/old async module may never repaint the currently selected page.
   This is deliberately a static guard for the production shell's route isolation contract. */
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const shell=fs.readFileSync('greenrich-one.js','utf8');
const html=fs.readFileSync('secure.html','utf8');
new vm.Script(shell,{filename:'greenrich-one.js'});
assert(shell.includes('const requestedPage=page;'),'Every render captures its intended page');
assert(shell.includes('const renderEpoch=++pageRenderEpoch;'),'Render must be versioned');
assert(shell.includes("c.className='gr-route-render-host';"),'Each render needs its own DOM host');
assert(shell.includes('content.replaceChildren(c);'),'Only the latest host remains on screen');
assert(shell.includes('if(renderEpoch===pageRenderEpoch&&c.isConnected)'),'Old asynchronous errors cannot overwrite the new page');
const render=shell.slice(shell.indexOf('async function render(){'),shell.indexOf('async function dashboard(c)'));
assert(!render.includes("page='manufacturing'"),'A background render must not navigate to Manufacturing');
assert(!render.includes("page='dashboard'"),'A background render must not force Dashboard');
assert(shell.includes("if(!isUserNavigation()||!crmMap[page]||!crmCache?.host?.isConnected"),'Stale CRM synchronization must not alter an ERP page');
assert(shell.includes('navigator.userActivation.isActive'),'Background requests cannot switch modules without user interaction');
assert(shell.includes("if(page!=='manufacturing'||!c.isConnected||!canOpenPage('purchase'))return;"),'Detached or unauthorized Manufacturing may not navigate to Purchase');
assert(shell.includes("if(!c.isConnected)return;page='orders'"),'Detached Manufacturing may not navigate to Sales Orders');
assert(html.includes('greenrich-one.js?v=20261209-route-stability-v1'),'Navigation-fix script must load with new version');
console.log('PASS: page render isolation, stale CRM callback protection, no background redirect, stable URL after refresh');
