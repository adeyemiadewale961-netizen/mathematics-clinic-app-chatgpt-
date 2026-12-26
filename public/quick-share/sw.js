const DB_NAME="quick-share-inbox-v1", STORE="incoming";
function openDb(){return new Promise((resolve,reject)=>{const r=indexedDB.open(DB_NAME,1);r.onupgradeneeded=()=>r.result.createObjectStore(STORE,{keyPath:"id",autoIncrement:true});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function saveFiles(files){const db=await openDb();await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite"),s=tx.objectStore(STORE);for(const file of files){if(file instanceof File&&file.size>0)s.add({file,name:file.name,type:file.type,size:file.size,createdAt:Date.now()});}tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();}
self.addEventListener("install",e=>e.waitUntil(self.skipWaiting()));
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method==="POST"&&url.pathname.endsWith("/receive")){
  event.respondWith((async()=>{try{const form=await req.formData(),files=form.getAll("files").filter(x=>x instanceof File);await saveFiles(files);return Response.redirect(new URL("./?received=1",self.registration.scope),303);}catch(e){return new Response("Quick Share could not receive those files. Open Quick Share and try again.",{status:400,headers:{"Content-Type":"text/plain"}});}})());
 }
});