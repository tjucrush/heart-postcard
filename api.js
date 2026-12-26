// Only a public Supabase client key. Player credentials are random per device and room.
const endpoint = "https://fapzsozkulqvtfnvwqua.supabase.co/rest/v1/rpc/hh_heart";
const publishable = "sb_publishable_tz4JETeM3pL9T2GtcBUjGA_hTmfZ8ri";
const prefix = 'heart.postcard.v1.';
const here = new Map();
const validId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const credential = /^[a-f0-9]{64}$/;
const messages = {
  offline:'没连上房间，请检查网络后重试。', invalid:'这张邀请已失效，请让朋友重新发一张。',
  expired:'这间房已结束或过期，开一局新的吧。', closed:'这局已经结束了。',
  full:'两个座位都有人了，可以另开一局。', busy:'现在开房的人有点多，请稍等一会儿。',
  stale:'题目已经更新了，正在同步。', unsupported:'请用系统浏览器打开安全链接再试。'
};
function fault(code) {
  return Object.assign(new Error(messages[code] || messages.offline), {code});
}
function token() {
  if (!globalThis.crypto?.getRandomValues) throw fault('unsupported');
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), x => x.toString(16).padStart(2,'0')).join('');
}
function uuid() {
  const s=token();
  return [s.slice(0,8),s.slice(8,12),'4'+s.slice(13,16),'8'+s.slice(17,20),s.slice(20,32)].join('-');
}
function storage() {
  for (const k of ['localStorage','sessionStorage']) {
    try { if (window[k]) return window[k]; } catch {}
  }
}
function remember(record) {
  here.set(record.id, record);
  try { storage()?.setItem(prefix+record.id,JSON.stringify(record)); } catch {}
}
function load(id) {
  if (!validId.test(id)) return;
  let data=here.get(id);
  if (!data) try { data=JSON.parse(storage()?.getItem(prefix+id)); } catch {}
  if (data && data.id===id && credential.test(data.token) && data.until>Date.now()) return data;
}
function discard(id) {
  here.delete(id);
  try { storage()?.removeItem(prefix+id); } catch {}
}
function clean() {
  const s=storage();
  try {
    for (let i=(s?.length||0)-1; i>=0; --i) {
      const key=s.key(i);
      if (key?.startsWith(prefix) && !load(key.slice(prefix.length))) s.removeItem(key);
    }
  } catch {}
}
clean();
function readHash() {
  const p=new URLSearchParams(location.hash.slice(1));
  return {id:p.get('r')||'', invite:p.get('i')||''};
}
function roomUrl(id,invite) {
  return location.origin+location.pathname+'#r='+id+(invite?'&i='+invite:'');
}
function navigate(url) {
  try { history.replaceState(null,'',url); } catch { location.replace(url); }
}
export function currentRoom() {
  const {id,invite}=readHash();
  if(!validId.test(id))return null;
  const s=load(id);
  return {id, joined:!!s?.joined, invite:credential.test(invite)};
}
export function inviteLink() {
  const {id}=readHash();
  const s=load(id);
  return s?.host && credential.test(s.invite) ? roomUrl(id,s.invite) : '';
}
export function forgetRoom() {
  navigate(location.origin+location.pathname);
}
async function rpc(payload) {
  const ac=new AbortController();
  const timer=setTimeout(()=>ac.abort(),12000);
  let res;
  try {
    const req=await fetch(endpoint,{method:'POST',cache:'no-store',signal:ac.signal,
      credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      headers:{'Content-Type':'application/json',apikey:publishable},
      body:JSON.stringify({p:payload})});
    if(!req.ok)throw fault('offline');
    res=await req.json();
  }catch{throw fault('offline');}finally{clearTimeout(timer);}
  if(res?.error) throw fault(res.error);
  if(!res || res.id!==payload.id || !res.state) throw fault('offline');
  return res;
}
export async function createRoom(name,theme,ids) {
  const id=uuid(), secret=token(), invite=token();
  const room=await rpc({op:'create',id,token:secret,invite,name:name.trim(),theme,ids});
  remember({id,token:secret,invite,host:true,joined:true,until:Date.parse(room.expires)});
  navigate(roomUrl(id,invite));
  return room;
}
export async function joinRoom(name) {
  const {id,invite}=readHash();
  if (!validId.test(id)||!credential.test(invite)) throw fault('invalid');
  const prev=load(id);
  if(prev?.joined)return getRoom();
  // Preserve the same credential for a retry after a lost response.
  const s=prev||{id,token:token(),host:false,joined:false,until:Date.now()+86400000};
  remember(s);
  const room=await rpc({op:'join',id,invite,token:s.token,name:name.trim()});
  s.joined=true; s.until=Date.parse(room.expires); remember(s);
  if (readHash().id===id) navigate(roomUrl(id));
  return room;
}
async function action(op,extra) {
  const {id}=readHash();
  const seat=load(id);
  if(!seat?.joined)throw fault('expired');
  try {
    const r=await rpc({id,token:seat.token,op,...extra});
    if(r.state==='closed')discard(id);
    return r;
  } catch(err) {
    if(err.code==='expired'||err.code==='closed')discard(id);
    throw err;
  }
}
export const getRoom=()=>action('get');
export const answer=(round,choice)=>action('answer',{round,choice});
export const next=round=>action('next',{round});
export const closeRoom=()=>action('close');
