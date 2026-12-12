// The /admin page: see every key, where each copy has run, switch a key off, move it to a new address,
// issue a key by hand, and look up a mark found in a leaked copy. Everything shown is escaped:
// web addresses come from the apps' check-ins, so anyone could have typed them.
export const ADMIN_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TransformBiz licenses</title>
<style>
body{font:14px/1.5 system-ui,Arial,sans-serif;color:#101828;background:#f4f6fa;margin:0;padding:24px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:22px 0 8px}
.card{background:#fff;border:1px solid #e6e9f0;border-radius:10px;padding:14px 16px;margin:10px 0}
.muted{color:#586174;font-size:12.5px}.bad{color:#c42b2b}.ok{color:#16803c}
table{border-collapse:collapse;width:100%;margin-top:8px}td,th{text-align:left;padding:4px 8px 4px 0;border-bottom:1px solid #eef0f4;font-size:13px;vertical-align:top}
input,button,select{font:inherit;padding:6px 9px;border:1px solid #cfd4de;border-radius:7px}button{background:#fff;cursor:pointer}button.primary{background:#4338ca;color:#fff;border-color:#4338ca}
code{font-family:ui-monospace,monospace;font-size:12.5px}.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
</style></head><body>
<h1>TransformBiz licenses</h1><p class="muted">Each sold copy checks its key here when it starts. Red rows are copies that tried to run where they aren't licensed.</p>
<div id="login" class="card row"><input id="tok" type="password" placeholder="Admin token" size="40"><button class="primary" onclick="setTok()">Open</button></div>
<div id="main" hidden>
 <div class="card"><h2 style="margin-top:0">Find who a leaked copy came from</h2><div class="row"><input id="mark" placeholder="Mark, e.g. 7K3QMX2P" size="20"><button onclick="trace()">Look up</button><span id="traced"></span></div>
 <p class="muted">Get the mark with: node scripts/license/trace-copy.mjs &lt;folder, zip or web address&gt;</p></div>
 <div class="card"><h2 style="margin-top:0">Issue a key by hand</h2><div class="row">
  <input id="n_ref" placeholder="Order ref" size="14"><input id="n_name" placeholder="Buyer name"><input id="n_email" placeholder="Buyer email"><input id="n_biz" placeholder="Business">
  <select id="n_prod"><option value="crm">360° CRM package (seven apps)</option><option value="crm360">360° CRM on its own</option><option value="delegation">Delegation</option><option value="kpi">KPI Tracker</option><option value="sales">Sales Workflow</option><option value="payments">Payment Manager</option><option value="inventory">Inventory</option><option value="procurement">Procurement</option><option value="payroll">HR Payroll</option><option value="workflow">Workflow Automation</option></select>
  <button class="primary" onclick="issue()">Issue key</button><span id="issued"></span></div></div>
 <h2>Keys</h2><div id="keys"></div><h2>Unknown keys that tried to check in</h2><div id="unknown" class="muted"></div>
</div>
<script>
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const T=()=>sessionStorage.getItem('tbl_admin')||'';
function setTok(){sessionStorage.setItem('tbl_admin',document.getElementById('tok').value.trim());load()}
async function api(path,opt={}){const r=await fetch(path,{...opt,headers:{'Content-Type':'application/json',Authorization:'Bearer '+T()}});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||r.status);return d}
const when=s=>s?new Date(s).toLocaleString():'';
function seen(list){if(!list.length)return '<p class="muted">Not used yet. The first web address it runs on is saved.</p>';
 return '<table><tr><th>Web address</th><th>App</th><th>First</th><th>Last</th><th>Checks</th><th>Country</th><th>Result</th></tr>'+list.map(r=>'<tr class="'+(r.blocked?'bad':'')+'"><td>'+esc(r.domain)+'</td><td>'+esc(r.app)+'</td><td>'+esc(when(r.first))+'</td><td>'+esc(when(r.last))+'</td><td>'+r.checks+'</td><td>'+esc(r.countries.join(', '))+'</td><td>'+esc(r.results.join(', '))+'</td></tr>').join('')+'</table>'}
async function load(){try{const d=await api('/v1/admin/keys');document.getElementById('login').hidden=true;document.getElementById('main').hidden=false;
 document.getElementById('keys').innerHTML=d.keys.map(k=>'<div class="card"><div class="row"><b>'+esc(k.buyer_name||'(no name)')+'</b> <span class="muted">'+esc(k.business)+' · '+esc(k.buyer_email)+' · order '+esc(k.order_ref)+'</span> <span class="'+(k.status==='active'?'ok':'bad')+'">'+esc(k.status)+'</span></div>'+
 '<div class="muted"><code>'+esc(k.key)+'</code> · mark <code>'+esc(k.mark)+'</code> · apps '+esc(k.apps.join(', '))+' · addresses '+esc(k.domains.join(', ')||'none yet')+' (up to '+k.max_domains+')</div>'+seen(k.seen)+
 '<div class="row" style="margin-top:8px"><button data-k="'+esc(k.key)+'" data-s="'+(k.status==='active'?'revoked':'active')+'" onclick="setStatus(this)">'+(k.status==='active'?'Switch off':'Switch on')+'</button><button data-k="'+esc(k.key)+'" onclick="resetDomains(this)">Clear saved addresses</button></div></div>').join('')||'<p class="muted">No keys yet.</p>';
 document.getElementById('unknown').innerHTML=d.unknown.length?d.unknown.map(u=>'<div class="card"><code>'+esc(u.key)+'</code>'+seen(u.seen)+'</div>').join(''):'None.'}
 catch(e){document.getElementById('login').hidden=false;document.getElementById('main').hidden=true;if(T())alert('Could not load: '+e.message)}}
async function setStatus(b){if(!confirm((b.dataset.s==='revoked'?'Switch off ':'Switch on ')+b.dataset.k+'?'))return;await api('/v1/admin/keys/'+b.dataset.k,{method:'POST',body:JSON.stringify({status:b.dataset.s})});load()}
async function resetDomains(b){if(!confirm('Clear the saved web addresses for '+b.dataset.k+'? The next address it opens on is saved instead.'))return;await api('/v1/admin/keys/'+b.dataset.k,{method:'POST',body:JSON.stringify({domains:[]})});load()}
async function trace(){const m=document.getElementById('mark').value.trim();const o=document.getElementById('traced');try{const k=await api('/v1/admin/trace?mark='+encodeURIComponent(m));o.innerHTML='<b>'+esc(k.buyer_name)+'</b> '+esc(k.business)+' · '+esc(k.buyer_email)+' · order '+esc(k.order_ref)+' · <code>'+esc(k.key)+'</code>'}catch(e){o.textContent=e.message}}
async function issue(){const v=id=>document.getElementById(id).value.trim();const o=document.getElementById('issued');try{const k=await api('/v1/admin/keys',{method:'POST',body:JSON.stringify({order_ref:v('n_ref'),buyer_name:v('n_name'),buyer_email:v('n_email'),business:v('n_biz'),products:[v('n_prod')]})});o.innerHTML='<code>'+esc(k.key)+'</code>'+(k.existing?' (this order already had a key)':'');load()}catch(e){o.textContent=e.message}}
if(T())load();
</script></body></html>`
