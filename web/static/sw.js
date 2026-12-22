/* Only static application files may use Cache Storage. Never intercept state,
   authentication, arbitrary destinations or non-GET requests. */
const CACHE="campus-desk-community-ui-v1";
const base=new URL("./",self.location.href);
const staticURLs=new Set(["manifest.json","icon-180.png","icon-192.png","icon-512.png"].map(path=>new URL(path,base).href));
self.addEventListener("message",event=>{
  if(event.data==="campus-api-policy")event.ports[0]?.postMessage("api-network-only-v1");
});
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    const names=await caches.keys();
    await Promise.all(names.filter(name=>name.startsWith("campus-desk-community-")&&name!==CACHE).map(name=>caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch",event=>{
  const req=event.request;
  if(req.method!=="GET")return;
  const url=new URL(req.url);
  if(url.origin!==base.origin||url.pathname.startsWith("/api/")||url.pathname.startsWith("/cdn-cgi/"))return;
  const page=req.mode==="navigate"&&
    [base.href,new URL("index.html",base).href,new URL("校园台.html",base).href].includes(url.href);
  if(!page&&!staticURLs.has(url.href))return;
  event.respondWith((async()=>{
    let res;
    try{res=await fetch(req);}
    catch{
      const saved=await caches.open(CACHE).then(cache=>cache.match(req)).catch(()=>null);
      return saved||new Response("暂时离线，请联网后刷新。",{status:503,headers:{"Content-Type":"text/plain;charset=utf-8"}});
    }
    const type=res.headers.get("Content-Type")||"";
    const expected=page?/^text\/html\b/i:/^(image\/png|application\/(manifest\+json|json))\b/i;
    // A login redirect or an error page must never replace the application shell.
    if(res.status===200&&!res.redirected&&res.url===url.href&&expected.test(type)&&
       !/no-store/i.test(res.headers.get("Cache-Control")||"")){
      const copy=res.clone();
      try{
        if(!page||(await res.clone().text()).includes('id="appBar"')){
          const cache=await caches.open(CACHE);await cache.put(req,copy);
        }
      }catch{/* Missing quota must never prevent an online response. */}
    }
    return res;
  })());
});
