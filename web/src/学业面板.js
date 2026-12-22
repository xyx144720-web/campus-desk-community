"use strict";

// 共享界面。通过现有渲染和受版本保护的同步通道保存个人操作。
const Study = (() => {
  const plan = () => Curriculum.plan(S);
  const records = () => Curriculum.earned(S.earnedV1,plan().byName);
  const earnedText = n => n === null ? "未记录" : n + " 学分";
  const marker = category => `<i class="study-dot group-${category ?? "other"}" aria-hidden="true"></i>`;
  const back = title => `<div class="hd study-heading"><button class="ib" data-a="study-back" aria-label="返回">${icon("back")}</button><h1>${title}</h1></div>`;
  const cancel = '<button class="btn" data-sub="cancel">取消</button>';
  const submit = (name,disabled=false) => `<button class="btn primary" data-sub="ok" ${disabled ? "disabled" : ""}>${name}</button>`;
  const feedback = '<p id="study-error" role="alert" tabindex="-1" hidden></p>';
  const summaryText = s => {
    const detail = s.missing + s.inconsistent;
    const amount = detail === s.count ? "" : " · " + (detail ? "已填 " : "") + s.credits + " 学分";
    return `${s.count} 门 · ${s.slots} 条排课${amount}${s.missing ? " · " + s.missing + " 门待填学分" : ""}${s.inconsistent ? " · " + s.inconsistent + " 门学分待核" : ""}`;
  };

  function home() {
    return `<div class="study-home" aria-label="学业与校务">
      <button data-a="study-map"><i>${icon("school",22)}</i><span><b>课程地图</b><small>八学期 · 学分</small></span>${chevron()}</button>
      <button data-a="study-news"><i>${icon("note",20)}</i><span><b>校务消息</b><small>学校官网</small></span>${chevron()}</button>
    </div>`;
  }

  function bar() {
    const updated = S.timetableV1?.updated;
    const summary = Schedule.summary(S.courses);
    return `<section class="study-bar">
      <div class="grow"><b id="study-summary">${summary.count ? summaryText(summary) : "本学期还没有排课"}</b>
        <small>${esc(S.settings.termStart)} 起 · ${S.settings.weeks} 周${updated ? " · 上次导入 <time>" + esc(updated) + "</time>" : ""}</small>
        <small>未接入实时课表，变更请重新导入或手动编辑。</small></div>
      <div class="study-actions">
        ${btn("study-map","school","课程地图","","text")}
        ${btn("study-import","restore","导入课表","","tone")}
      </div>
      ${Schedule.archives(S).length ? '<button class="act" data-a="study-archives">切换学期'+chevron()+'</button>' : ""}
    </section>`;
  }

  function news() {
    const name=S.settings.school||"尚未填写学校";
    const url=typeof S.settings.schoolUrl==="string" && /^https:\/\/[^\s]+$/i.test(S.settings.schoolUrl)?S.settings.schoolUrl:"";
    return back("校务消息")+ `<section class="card study-news">
      <div class="study-overline">您自行配置的学校入口</div><h2>${esc(name)}</h2>
      <p>校园台不预置任何学校的网址，也不会后台访问外部网站。请填写并自行核对本校官方 HTTPS 入口。</p>
      ${url?'<a class="btn tone" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" href="'+esc(url)+'">打开学校网址 '+icon("link",17)+'</a>':""}
      ${btn("study-school","sliders","设置学校入口","","tone")}
      <div class="study-rule"></div><h3>课务安排</h3>
      <p>没有教务实时接口。请自行导入经核对的课表，不要粘贴教务账号或密码。</p>
      ${btn("study-import","restore","导入课表","","text")}
    </section>`;
  }
  function schoolSheet(){
    const before=JSON.stringify(S);
    openSheet("设置学校入口",'<div class="study-form">'+field("学校 / 专业",'<input id="school-name" maxlength="120" value="'+esc(S.settings.school||"")+'">')+field("学校官网（HTTPS，可留空）",'<input id="school-url" type="url" placeholder="https://…" value="'+esc(S.settings.schoolUrl||"")+'">')+feedback+'</div>',cancel+submit("保存"),()=>{
      const name=$("#school-name").value.trim(),raw=$("#school-url").value.trim();
      let url="";
      if(raw){try{const u=new URL(raw);if(u.protocol!=="https:"||u.username||u.password)throw Error();url=u.href;}catch{return error("请填写不含账号密码的 HTTPS 网址。");}}
      if(!commitStudy({...S,settings:{...S.settings,school:name,schoolUrl:url}},before,false))return;
      closeSheet();render();toast("学校入口已保存");
    });
  }

  function row(course, earned) {
    const recorded = earned.records.get(course.name);
    const group = plan().categories[course.category]?.[0] || "分类待核";
    return `<button class="study-row" data-a="study-credit"${inkId(course.name)}>
      ${marker(course.category)}<span class="grow"><b>${esc(course.name)}</b>
      <small>${esc(course.note || group)}${recorded ? '<strong>已登记 ' + recorded.units/100 + ' 学分</strong>' : ""}</small></span>
      <span class="study-amount">${course.credits} <small>学分</small></span>${chevron()}</button>`;
  }

  function termList(term, earned) {
    const picker = plan().terms.map(t => `<button data-a="study-term" data-term="${t.number}" aria-pressed="${t.number===term.number}"
      aria-label="第 ${t.number} 学期，${t.label}，计划 ${t.header} 学分">
      <b>${t.label}</b><small>${t.header} 学分</small></button>`).join("");
    const warning = term.subtotal !== term.header
      ? `<p class="study-warning">原图表头 ${term.header} 学分，逐门相加为 ${term.subtotal} 学分，相差 ${term.subtotal-term.header} 学分，待教务核实。</p>` : "";
    return `<div class="study-picker" role="group" aria-label="选择学期">${picker}</div>
      <div class="study-columns">
        <section class="card study-list" aria-live="polite">
          <h2>第 ${term.number} 学期 <small>${term.period}</small></h2>
          <p>${term.courses.length} 门 · 明细 ${term.subtotal} 学分</p>${warning}
          ${term.courses.map(c => row(c,earned)).join("") || "<p>本学期暂无规划课程，可手动添加。</p>"}
          ${btn("study-add-plan","plus","添加规划课程","","tone")}
        </section>
        <aside class="card study-list"><h2>个人规划</h2>
          ${btn("study-goal","sliders","设置毕业总目标","","tone")}
          <div class="study-rule"></div><h3>记录已获学分</h3>
          <p>点选课程，核对成绩单后手动登记。课程地图不会向课表添加日程。</p>
        </aside>
      </div>`;
  }

  function requirements(earned) {
    const groups = plan().categories.map(([name, required],i) =>
      `<tr><th scope="row">${marker(i)}${name}</th><td>${required ?? "未设置"}</td><td>${earned.sums[i] || "—"}</td></tr>`).join("");
    const logged = [...earned.records.keys()].map(name => row(plan().byName.get(name),earned)).join("");
    return `<div class="study-columns">
      <section class="card study-list"><h2>个人学分统计</h2>
        <table><caption>单位为学分。横线表示尚未登记。</caption><thead><tr><th>课程性质</th><th>要求</th><th>已登记</th></tr></thead>
          <tbody>${groups}</tbody><tfoot><tr><th>毕业总目标</th><td>${plan().goal ?? "未设置"}</td><td>${earned.total ?? "—"}</td></tr></tfoot>
        </table>
        <p>以学校最终认定为准。分类目标以学校规定为准；本版支持设置个人毕业总目标。</p>
      </section>
      <section class="card study-list"><h2>已获学分 <small>${earnedText(earned.total)}</small></h2>
        <p>仅汇总你按成绩单登记的地图课程，不代表完整成绩单或毕业审核结果。</p>
        ${logged || '<p>还没有登记。选中已通过的课程，填写成绩单上的实际学分。</p>'}
        <button class="act" data-a="study-section" data-key="map">去课程地图登记 ${chevron()}</button>
      </section>
    </div>`;
  }

  function notes() {
    return `<section class="card study-notes"><h2>学分怎么算</h2>
      <p>课程地图、排课和已获学分是不同记录。本版不包含学校培养方案，请按本校规定手动加入规划课程并设置毕业总目标。</p>
      <p>已获学分仅统计您核对成绩单后手动登记的记录。通过课程详情登记或撤销，不能替代学校的正式学籍与毕业审核。</p>
      <p>本地保存，不自动链接教务系统；需要跨设备时可自行部署受保护的同步服务。</p></section>`;
  }
  function goalSheet(){
    const before=JSON.stringify(S);
    openSheet("设置毕业总目标",'<div class="study-form">'+field("总学分（可留空）",'<input id="study-goal" inputmode="decimal" type="number" min="0.01" max="1000" step="0.01" value="'+(plan().goal??"")+'">')+feedback+'</div>',cancel+submit("保存"),()=>{
      const raw=$("#study-goal").value.trim(),n=raw?Number(raw):null;
      if(n!==null&&(!Number.isFinite(n)||n<=0||n>1000))return error("请输入 0 到 1000 之间的正学分。");
      if(!commitStudy({...S,curriculumV1:{...S.curriculumV1,goal:n,courses:plan().catalog}},before,false))return;
      closeSheet();render();toast("目标已保存");
    });
  }
  function planSheet(name){
    const p=plan(),old=p.byName.get(name),before=JSON.stringify(S);
    const options=p.categories.map(([n],i)=>'<option value="'+i+'" '+(old?.category===i?"selected":"")+'>'+esc(n)+'</option>').join("");
    const semester=Array.from({length:8},(_,i)=>'<option value="'+(i+1)+'" '+((old?.term||nav.studyTerm||1)===i+1?"selected":"")+'>'+ (i+1) +'</option>').join("");
    openSheet(old?"编辑规划课程":"添加规划课程",'<div class="study-form">'+field("课程名（唯一）",'<input id="plan-title" maxlength="120" value="'+esc(old?.name||"")+'">')+field("计划学分",'<input id="plan-credit" type="number" min="0.01" max="30" step="0.01" value="'+(old?.credits??"")+'">')+field("学期",'<select id="plan-term">'+semester+'</select>')+field("分类",'<select id="plan-category">'+options+'</select>')+feedback+'</div>',cancel+submit("保存"),()=>{
      const nextName=$("#plan-title").value.trim(),credits=Number($("#plan-credit").value),term=Number($("#plan-term").value),category=Number($("#plan-category").value);
      if(!Curriculum.validText(nextName)||!Curriculum.validCredits(credits))return error("请输入有效课程名和 0.01—30 学分。");
      if(nextName!==name&&p.byName.has(nextName))return error("已有同名课程，请使用唯一名称。");
      if(old&&records().records.has(name)&&nextName!==name)return error("已经登记学分的课程不能改名，请先撤销该登记。");
      const courses=p.catalog.filter(c=>c.name!==name);
      if(courses.length>=500)return error("个人课程地图至多容纳 500 门课。");
      courses.push({name:nextName,credits,term,category});
      if(!commitStudy({...S,curriculumV1:{goal:p.goal,courses}},before,false))return;
      nav.studyTerm=term; closeSheet();render();toast("规划课程已保存");
    });
  }

  function map() {
    const earned = records(), term = plan().terms[(nav.studyTerm || 1)-1], section = nav.studySection || "map";
    const tabs = [["map","学期计划"],["credits","毕业学分"],["notes","修读说明"]];
    return back("课程地图") + `<section class="study-intro card">
      <div><h2>${plan().title}</h2><p>个人手动规划。上课时间和地点以正式课表为准。</p></div>
      <dl><div><dt>毕业目标</dt><dd>${plan().goal ?? "未设置"} <small>学分</small></dd></div>
        <div><dt>已获学分</dt><dd>${earnedText(earned.total)}</dd></div></dl>
      </section>
      <div class="study-sections">${segment("study",tabs,section,"study-section","key","课程地图内容")}</div>
      ${section==="credits" ? requirements(earned) : section==="notes" ? notes() : termList(term,earned)}
      <small class="study-source">来源 · ${plan().source}</small>`;
  }

  function error(message) {
    const p = $("#study-error");
    if (!p || !$("#sheet").classList.contains("on")) return toast(message);
    p.hidden = false;
    p.textContent = message;
    p.focus({preventScroll:true});
    p.scrollIntoView({block:"nearest"});
  }

  function creditSheet(name) {
    const course = plan().byName.get(name);
    if (!course) return;
    const before = JSON.stringify(S), entry = records().records.get(name);
    const body = `<div class="study-form">
      <h3>${esc(name)}</h3>
      <p>${course.term ? "第 " + course.term + " 学期" : esc(course.note)} · 计划 ${course.credits} 学分</p>
      ${entry ? "<p>已按成绩单登记 · " + esc(entry.date) + "</p>" : ""}
      ${field("成绩单上的已获学分",`<input id="study-award" inputmode="decimal" type="number" min="0.01" max="30" step="0.01" value="${entry ? entry.units/100 : ""}" placeholder="按实际成绩填写">`)}
      <label class="study-check"><input type="checkbox" id="study-verified">我已核对成绩单，确认获得以上学分</label>
      <p>手动登记仅用于个人统计，不会改动课表或学校成绩。</p>
      <button class="btn tone" id="study-edit-plan">编辑规划课程</button>
      ${entry ? '<button class="btn danger" id="study-withdraw">撤销这条登记</button>' : '<button class="btn danger" id="study-delete-plan">移除规划课程</button>'}
      ${feedback}</div>`;
    function persist(value) {
      const entries = (S.earnedV1 || []).filter(e => e.name !== name);
      if (value) entries.push(value);
      if (!commitStudy({...S,earnedV1:entries},before,false)) return;
      closeSheet(); render(); toast(value ? "已登记学分" : "已撤销登记");
    }
    openSheet("登记已获学分",body,cancel+submit("确认登记"),() => {
      let amount;
      try { amount = Schedule.credit($("#study-award").value); }
      catch (e) { return error(e.message); }
      if (!amount || !$("#study-verified").checked) return error("请填写正数学分，并核对成绩单后勾选确认");
      persist({name,units:Math.round(amount*100),source:"transcript",date:iso(today())});
    });
    $("#study-edit-plan").onclick=()=>{closeSheet();planSheet(name);};
    if(!entry)$("#study-delete-plan").onclick=()=>{
      if(!confirm("移除这条规划课程？不会改动实际课表。"))return;
      if(!commitStudy({...S,curriculumV1:{goal:plan().goal,courses:plan().catalog.filter(c=>c.name!==name)}},before,false))return;
      closeSheet();render();toast("已移除规划课程");
    };
    if (entry) $("#study-withdraw").onclick = () => {
      if (confirm("撤销这门课程的已获学分记录？")) persist(null);
    };
  }

  const inputHint = "同一排课编号用于更新同一时段。一门课有多个时段时，排课编号不同，课程号相同。";
  function startImport(draft={}) {
    const termStart = draft.termStart ?? S.settings.termStart, weeks = draft.weeks ?? S.settings.weeks;
    const body = `<div class="study-form">
      <p>未接入实时课表。请用教务确认的安排填写模板，只导入排课信息，不要粘贴账号或密码。</p>
      <div class="study-actions">
        <button class="btn tone" data-a="study-template">${icon("backup",17)} 下载模板</button>
        <button class="btn text" id="study-pick">${icon("file",17)} 选择文件</button>
        <input hidden type="file" id="study-file" accept=".csv,.tsv,.json,text/csv,application/json">
      </div>
      ${field("粘贴表格（含表头）、CSV 或 JSON",`<textarea id="study-input" spellcheck="false" autocorrect="off" autocomplete="off" placeholder="${esc(Schedule.template)}">${esc(draft.raw || "")}</textarea>`,inputHint)}
      <div class="f2">
        ${field("第一周的周一",`<input type="date" id="study-date" value="${esc(termStart)}">`)}
        ${field("总周数",`<input type="number" inputmode="numeric" min="1" max="30" id="study-weeks" value="${esc(weeks)}">`)}
      </div>
      <p>日期不同会另存并切换学期。JSON 如指定日期与周数，应和这里一致。</p>
      <label class="study-check"><input id="study-full" type="checkbox" ${draft.full ? "checked" : ""}>这是完整课表，移除新表中缺少且未经手改的旧导入排课</label>
      <p>默认只新增和更新。保留手工加课、个人记录以及手动修改和删除的结果。</p>
      ${feedback}
    </div>`;
    openSheet("导入课表",body,cancel+submit("预览变化"),() => {
      const input = {raw:$("#study-input").value,termStart:$("#study-date").value,
        weeks:$("#study-weeks").value,full:$("#study-full").checked};
      try { preview(Schedule.parse(input.raw), input); }
      catch (e) { error(e.message); }
    });
    const picker = $("#study-file"), input = $("#study-input"), submitButton = $('#shFoot [data-sub="ok"]');
    $("#study-pick").onclick = () => picker.click();
    picker.onchange = async () => {
      const file = picker.files[0];
      if (!file) return;
      picker.value = "";
      input.value = ""; $("#study-error").hidden = true;
      if (file.size > Schedule.limit) return error("文件过大，请使用 256 KB 以内的课表");
      input.disabled = submitButton.disabled = $("#study-pick").disabled = true;
      try {
        const raw = new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
        if (picker.isConnected) input.value = raw;
      } catch {
        if (picker.isConnected) error("文件读取失败，请保存为 UTF-8 编码后再试");
      } finally {
        if (picker.isConnected) input.disabled = submitButton.disabled = $("#study-pick").disabled = false;
      }
    };
    $("#shClose").focus({preventScroll:true});
  }

  function detail(c) {
    const parity = {odd:"单周",even:"双周",all:"每周"}[c.parity] || "每周";
    const lines = [c.code,wdName(c.day) + " 第 " + c.start + "–" + (c.start+c.len-1) + " 节",
      c.from+"–"+c.to+" 周 "+parity,c.room,c.teacher,c.credits == null ? "学分未填" : c.credits+" 学分"];
    return esc(lines.filter(Boolean).join(" · "));
  }
  function changeRow({kind,before,after,why}) {
    const labels = {add:"新增",update:"更新",remove:"移除",keep:"保留",same:"不变"};
    const course = kind==="keep" ? before || after : after || before;
    const skipped = kind==="keep" && before && after &&
      (before.name!==after.name || detail(before)!==detail(after));
    return `<li><strong class="study-change ${kind}">${esc(why || labels[kind])}</strong>
      <b>${esc(course.name)}</b> <small>${esc(course.campusSlot)}</small>
      ${kind==="update" ? '<small>原 · '+esc(before.name)+' · '+detail(before)+'</small>' : ""}
      <small>${kind==="update" ? "新 · " : ""}${detail(course)}</small>
      ${skipped ? '<small>未采用 · '+esc(after.name)+' · '+detail(after)+'</small>' : ""}</li>`;
  }
  function showTimetable(message) {
    closeSheet();
    nav.week = clamp(weekOf(today()),1,S.settings.weeks);
    nav.day = null; nav.homeDate = null;
    go("tt"); $("#view").focus({preventScroll:true}); toast(message);
  }

  function preview(data, input) {
    const before = JSON.stringify(S);
    const result = Schedule.preview(S, data, input);
    const {target,counts,switching,manual,changed} = result;
    const actions = ["remove","update","add","keep","same"];
    const rows = [...result.changes].sort((a,b) => actions.indexOf(a.kind)-actions.indexOf(b.kind)).map(changeRow).join("");
    const confirmChange = switching || counts.remove > 0;
    const body = `<div class="study-form">
      <p>${esc(target.termStart)} 起 · ${target.weeks} 周 · ${target.periods.length} 节作息</p>
      <h3>新增 ${counts.add} · 更新 ${counts.update} · 移除 ${counts.remove}</h3>
      <p>${counts.same} 条不变，保留 ${manual} 条手工排课，另有 ${counts.keep} 条保留原状。待办、资料、目标、打卡和已获学分不变。</p>
      <p>确认后的课表<br><b>${esc(summaryText(result.summary))}</b></p>
      ${switching ? '<p class="study-warning">第一周日期不同，当前学期将存档，确认后切换到新选学期。可在课表中切回。</p>' : ""}
      ${changed ? "<p>仅确认后保存。导入前的整份备份可在「我的」下载，再次导入会更新这份备份。</p>" : "<p>没有需要保存的变化。</p>"}
      ${confirmChange ? `<label class="study-check"><input type="checkbox" id="study-consent">确认${switching ? "存档并切换学期" : ""}${counts.remove ? (switching?"，并":"")+"移除 "+counts.remove+" 条旧排课" : ""}</label>` : ""}
      ${feedback}
      <ol class="study-changes">${rows}</ol>
    </div>`;
    const backButton = input ? '<button class="btn" id="study-revise">返回修改</button>' : cancel;
    openSheet("预览课表变化",body,backButton+submit("确认导入",!changed),() => {
      if (!changed) return;
      if (confirmChange && !$("#study-consent").checked) return error("请先核对并勾选确认变更");
      try {
        const next = Schedule.apply(S,result,uid,iso(today()));
        if (commitStudy(next,before,true)) showTimetable("课表与日程已更新");
      } catch(e) { error(e.message); }
    });
    if (input) $("#study-revise").onclick = () => startImport(input);
    $("#shClose").focus({preventScroll:true});
  }

  function archives() {
    const before = JSON.stringify(S);
    const body = Schedule.archives(S).map(t => `<button class="pref" data-term-start="${esc(t.termStart)}">
      <span class="grow"><b>${esc(t.termStart)} 起 · ${t.weeks} 周</b><small>${summaryText(Schedule.summary(t.courses))}</small></span>${chevron()}</button>`).join("");
    openSheet("切换学期",'<div class="study-form"><p>切换时会保存当前课表和作息。其他个人记录保持不变。</p>'+feedback+body+"</div>",cancel);
    $$("[data-term-start]",$("#shBody")).forEach(b => b.onclick = () => {
      if (!confirm("保存当前学期并切换到 "+b.dataset.termStart+" 开始的课表？")) return;
      try {
        const next = Schedule.switchTerm(S,b.dataset.termStart);
        if (commitStudy(next,before,true)) showTimetable("已切换学期");
      } catch(e) { error(e.message); }
    });
  }

  function preset() {
    // 预设可能包含个人待办等其他字段。只提取排课允许的列，仍走同一套预览。
    const seed = seedState();
    const courses = seed.courses.map((c,i) => ({
      id:"preset-"+(i+1), name:c.name, day:c.day, start:c.start, len:c.len, from:c.from ?? 1,
      to:c.to ?? seed.settings.weeks, parity:c.parity, teacher:c.teacher, room:c.room, credits:c.credits, code:c.code
    }));
    try { preview({courses,termStart:seed.settings.termStart,weeks:seed.settings.weeks}); }
    catch(e) { openSheet("虚构示例课表未导入",'<p class="study-warning">'+esc(e.message)+'</p>',cancel); }
  }

  function action(key, el) {
    switch (key) {
      case "study-map":
      case "study-news":
      case "study-result": {
        if ($("#sheet").classList.contains("on")) closeSheet();
        const course = plan().byName.get(el.dataset.id);
        nav.studySection = "map";
        nav.studyTerm = course?.term || nav.studyTerm || 1;
        go(nav.tab,key==="study-news" ? "news" : "curriculum");
        $("#view").focus({preventScroll:true});
        if (course) {
          const row = $$('[data-a="study-credit"]').find(b => b.dataset.id===course.name);
          row?.focus({preventScroll:true}); row?.scrollIntoView({block:"center"});
        }
        break;
      }
      case "study-back": {
        const dest = nav.sub==="news" ? "study-news" : "study-map";
        go(nav.tab); keepFocus(dest); break;
      }
      case "study-term": nav.studyTerm = +el.dataset.term; render(); break;
      case "study-section": nav.studySection = el.dataset.key; render(); keepFocus(key,el.dataset.key); break;
      case "study-credit": creditSheet(el.dataset.id); break;
      case "study-add-plan": planSheet(); break;
      case "study-goal": goalSheet(); break;
      case "study-school": schoolSheet(); break;
      case "study-import": startImport(); break;
      case "study-archives": archives(); break;
      case "study-template": download("课表模板.csv","\uFEFF"+Schedule.template,"text/csv;charset=utf-8"); break;
      case "study-backup": {
        const raw = stored(STUDY_BACKUP);
        if (raw) download("校园台-导入前备份.json",raw);
        else toast("暂无导入前备份");
        break;
      }
    }
  }

  function search() {
    return plan().catalog.map(c => [{id:c.name},"study-result","school",c.name,
      (c.term ? "第 "+c.term+" 学期" : c.note)+" · 计划 "+c.credits+" 学分","课程地图"]);
  }
  return {home,bar,map,news,action,search,preset,error};
})();
