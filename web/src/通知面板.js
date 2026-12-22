"use strict";
// Fixed-schema notification inbox. The site never handles SMS content or OTPs.
const Notify = (() => {
  const labels=Object.freeze({
    delivery:{label:"快递取件",icon:"folder",detail:{cainiao:"菜鸟",sf:"顺丰",jd:"京东",yto:"圆通",zto:"中通",sto:"申通",yunda:"韵达",ems:"EMS",general:"待取件"}},
    course:{label:"课程通知",icon:"school",detail:{schedule_change:"调课",assignment:"作业",exam:"考试",classroom:"教室",general:"查看课程安排"}},
    fee:{label:"缴费提醒",icon:"flag",detail:{tuition:"学费",water:"水费",electricity:"电费",dorm:"住宿费",campus_card:"校园卡",general:"查看缴费通知"}}
  });
  let messages=[], status="idle", paired=false, expiry=null, busy=false, filter="all";
  const idOK=s=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s);
  const validDate=s=>s===null||(typeof s==="string"&&/^20\d{2}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(new Date(s+"T00:00:00Z").valueOf())&&new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s);
  const validate=e=>e&&idOK(e.id)&&Object.hasOwn(labels,e.category)&&Object.hasOwn(labels[e.category].detail,e.detail)&&Number.isSafeInteger(e.receivedAt)&&validDate(e.dueDate);
  const selected=()=>messages.filter(x=>filter==="all"||x.category===filter);
  const todoId=e=>"notify-"+e.id;
  const added=e=>S.todos.some(t=>t.id===todoId(e));
  const title=e=>labels[e.category].label+" · "+labels[e.category].detail[e.detail];
  const localTime=n=>new Intl.DateTimeFormat("zh-CN",{month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).format(n);
  const supported=()=>!!SYNC_URL;
  const summary=()=>!supported()?"线上同步版可用":status==="ok"?(messages.length?messages.filter(e=>!added(e)).length+" 条待查看":"没有新消息"):status==="idle"?"短信分类 · 手机同步":status==="loading"?"正在检查…":"暂未连接 · 点击检查";
  function home(){
    return '<button class="notify-home" data-a="notify-open"><span class="notify-badge">'+icon("note",22)+'</span><span class="grow"><b>手机消息</b><small id="notify-home-caption">'+esc(summary())+'</small></span>'+chevron()+'</button>';
  }
  function card(e){
    return '<article class="notify-event"><div class="notify-event-info"><i class="notify-dot notify-'+e.category+'"></i><div class="grow"><b>'+
      esc(title(e))+'</b><small>短信分类 · '+esc(localTime(e.receivedAt))+(e.dueDate?' · 截止 '+esc(e.dueDate):'')+'</small></div></div>'+
      '<div class="notify-actions">'+(added(e)?'<span class="notify-confirmed">'+icon("check",16)+' 已加入待办</span>':btn("notify-add","plus","转待办",inkId(e.id),"tone"))+
      btn("notify-dismiss","close","移除",inkId(e.id),"text")+'</div></article>';
  }
  function view(){
    const stateText=status==="ok"?"最新手机消息":status==="loading"?"正在读取…":status==="error"?"无法读取，可能是离线、登录过期或服务器尚未开启。":"点击刷新检查。";
    const setup='<section class="card notify-card"><div class="notify-setup"><div><h2>手机消息助手</h2><p>'+
      (!supported()?"请打开正式 HTTPS 校园台使用。":status==="ok"?(paired?"已配对 · 有效期至 "+(expiry?esc(new Date(expiry).toLocaleDateString("zh-CN")):""):"尚未配对 Android 手机"):"连接状态待检查")+
      '</p></div><span class="notify-status">'+(paired?"已配对":"待配对")+'</span></div>'+
      '<p class="notify-copy">只同步快递取件、课程通知与缴费的分类和日期。不会上传短信原文、验证码或登录链接；你可在手机随时关闭监听。</p>'+
      (supported()?'<div class="notify-actions">'+btn("notify-pair","plus",paired?"更新配对令牌":"生成配对令牌","","primary")+
      (paired?btn("notify-revoke","close","取消配对","","text"):"")+'</div>':"")+'</section>';
    const tabs=[["all","全部"],["delivery","快递"],["course","课程"],["fee","缴费"]].map(([k,label])=>'<button class="btn '+(filter===k?"tone":"")+'" data-a="notify-filter" data-key="'+k+'" aria-pressed="'+(filter===k)+'">'+label+'</button>').join("");
    const list='<section class="card notify-card"><div class="sec-hd"><h2>收件箱 <span class="num">'+messages.length+'</span></h2>'+
      (supported()?btn("notify-refresh","sync","刷新","","text"):"")+'</div><p class="notify-copy" id="notify-status-message" role="status">'+esc(stateText)+'</p>'+
      (supported()?'<div class="notify-filters" role="group" aria-label="消息分类">'+tabs+'</div>':"")+
      '<div class="notify-list">'+(selected().map(card).join("")||empty("note",status==="ok"?"暂无匹配消息":"消息尚未载入",status==="ok"?"手机将来有匹配短信时，会自动出现在这里。":"连接后即可查看。"))+
      '</div><p class="notify-copy">保留最近 30 天的分类提醒，最多展示 500 条。转换为待办前请核对原通知；移除收件箱不会删除已建立的待办。</p></section>';
    return '<div class="hd study-heading"><button class="ib" data-a="notify-back" aria-label="返回">'+icon("back")+'</button><h1>手机消息</h1></div>'+
      '<div class="notify-layout">'+setup+list+'</div>';
  }
  function repaint(){
    if(nav.sub==="notifications"&&!$("#sheet").classList.contains("on"))render();
    else { const caption=$("#notify-home-caption");if(caption)caption.textContent=summary(); }
  }
  async function request(path,method="GET",body){
    if(!supported()||!await workerSafe())throw Error("offline");
    const opts={method,mode:"same-origin",credentials:"same-origin",cache:"no-store",redirect:"error",headers:{"X-Campus-Notifications":"1"}};
    if(body!==undefined){opts.body=JSON.stringify(body);opts.headers["Content-Type"]="application/json";}
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000);
    try{
      const r=await fetch("/api/notification-"+path,{...opts,signal:controller.signal});
      if(!r.ok||!/^application\/json\b/i.test(r.headers.get("Content-Type")||""))throw Error("remote_error");
      return await r.json();
    }finally{clearTimeout(timeout);}
  }
  async function refresh(force=false){
    if(busy||!supported()||(!force&&(document.hidden||!(nav.sub==="notifications"||nav.tab==="today"&&!nav.sub))))return;
    busy=true;
    if(status==="idle"||force){status="loading";repaint();}
    try{
      const [list,pair]=await Promise.all([request("inbox"),request("pairing")]);
      if(!Array.isArray(list.events)||list.events.length>500||!list.events.every(validate)||new Set(list.events.map(e=>e.id)).size!==list.events.length||
        typeof pair.paired!=="boolean"||(pair.paired&&!Number.isSafeInteger(pair.expiresAt)))throw Error("invalid_result");
      messages=list.events;paired=pair.paired;expiry=pair.expiresAt;status="ok";
    }catch{messages=[];paired=false;expiry=null;status="error";}
    finally{busy=false;repaint();}
  }
  async function pair(){
    if(busy)return;
    if(!confirm(paired?"更新配对会立即让旧手机的令牌失效，继续？":"生成 30 天有效的手机专用令牌？令牌只能追加分类提醒，不能读取个人记录。"))return;
    busy=true;
    try {
      const r=await request("pairing","POST");
      if(typeof r.token!=="string"||!/^[0-9a-f]{64}$/.test(r.token)||!Number.isSafeInteger(r.expiresAt))throw Error("invalid_result");
      paired=true;expiry=r.expiresAt;
      // Existing closeSheet clears study-form, including the readonly token.
      openSheet("配对 Android 手机",'<div class="study-form notify-token"><p>在手机消息助手中粘贴下方令牌。令牌只显示一次，请勿发给他人；30 天后可来此重新配对。</p><div class="f"><label for="notify-token-value">手机专用配对令牌</label><input id="notify-token-value" autocomplete="off" spellcheck="false" readonly value="'+esc(r.token)+'"></div><button class="btn tone" data-a="notify-copy-token">'+icon("copy")+' 复制令牌</button></div>','<button class="btn primary" data-sub="cancel">完成</button>');
    }catch{toast("生成失败，请联网检查后重试");}
    finally{busy=false;repaint();}
  }
  async function revoke(){
    if(busy||!confirm("取消配对？旧手机将无法继续同步消息，已同步分类提醒和待办仍保留。"))return;
    busy=true;
    try{const r=await request("pairing","DELETE");if(!r.revoked)throw Error();paired=false;expiry=null;toast("配对已取消");}
    catch{toast("取消配对未确认，请重试");}
    finally{busy=false;repaint();}
  }
  async function dismiss(id){
    if(busy||!messages.some(e=>e.id===id)||!confirm("从收件箱移除此消息？已加入的待办不会删除。"))return;
    busy=true;
    try{const r=await request("dismiss","POST",{id});if(!r.dismissed)throw Error();messages=messages.filter(e=>e.id!==id);toast("已移除");}
    catch{toast("移除失败，请重试");}
    finally{busy=false;repaint();}
  }
  function add(id){
    const e=messages.find(item=>item.id===id);if(!e||added(e))return;
    // A durable deterministic identifier prevents repeated imports between
    // browser reloads and ordinary ETag-protected cross-device sync.
    const due=e.dueDate?e.dueDate+"T23:59":"";
    const obj={id:todoId(e),title:title(e),due,course:"",prio:0,done:false,note:"来自手机短信分类，请在原通知核对详情。"};
    if(!confirm("将「"+obj.title+"」加入待办？"+(due?"日期按当日 23:59 保存。":"未识别截止日期，请自行补充。")))return;
    if(added(e))return;
    if(!commitStudy({...S,todos:[...S.todos,obj]},JSON.stringify(S),false)){toast("暂无法安全保存，请检查同步状态");return;}
    repaint();toast("已加入待办，可在待办页编辑");
  }
  function action(a,el){
    if(a==="notify-open"){filter="all";go(nav.tab,"notifications");refresh(true);}
    else if(a==="notify-back")go(nav.tab);
    else if(a==="notify-refresh")refresh(true);
    else if(a==="notify-filter"){filter=el.dataset.key;repaint();}
    else if(a==="notify-pair")pair();
    else if(a==="notify-revoke")revoke();
    else if(a==="notify-dismiss")dismiss(el.dataset.id);
    else if(a==="notify-add")add(el.dataset.id);
    else if(a==="notify-copy-token"){
      const input=$("#notify-token-value");if(!input)return;
      Promise.resolve(navigator.clipboard?.writeText(input.value)).then(()=>{if(navigator.clipboard)toast("已复制，请在手机上粘贴");else input.select();}).catch(()=>{input.select();toast("请手动复制");});
    }
  }
  return {home,view,action,refresh};
})();
