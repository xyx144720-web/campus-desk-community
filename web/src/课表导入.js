"use strict";

// 输入只是课表。解析、比对、汇总均不触碰 DOM、当前状态、存储或网络。
const Schedule = (() => {
  const limit = 256 * 1024;
  const columns = {
    排课编号: "id", 课程号: "code", 课程名: "name", 学分: "credits", 星期: "day",
    开始节次: "start", 连上几节: "len", 起始周: "from", 结束周: "to",
    单双周: "parity", 地点: "room", 老师: "teacher"
  };
  const template = Object.keys(columns).join(",") + "\nP01,K01,示例课程甲,2,三,3,2,1,16,每周,示例教室,示例教师\n";
  const record = v => v && typeof v === "object" && !Array.isArray(v);
  const requireThat = (ok, reason) => { if (!ok) throw new Error(reason); };
  const normalize = name => String(name).normalize("NFKC").toLowerCase().replace(/\s+/g,"");
  const validId = id => typeof id === "string" && /^[\p{L}\p{N}_.:/-]{1,64}$/u.test(id);

  function number(v, max = 30) {
    if (!(typeof v === "number" || typeof v === "string") || !/^\d+$/.test(String(v).trim())) return null;
    return +v >= 1 && +v <= max ? +v : null;
  }
  function credit(v) {
    if (v === undefined || v === null || v === "") return null;
    requireThat((typeof v === "number" || typeof v === "string") &&
      /^\d+(?:\.\d{1,2})?$/.test(String(v).trim()) && +v <= 30, "学分应在 0 至 30 之间，最多两位小数");
    return +v;
  }
  function monday(v) {
    if (typeof v !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(v + "T00:00:00Z");
    return d.getUTCDay() === 1 && d.toISOString().slice(0,10) === v;
  }
  function validPeriod(p) {
    const time = v => typeof v === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
    return record(p) && time(p.s) && time(p.e) && p.s < p.e;
  }

  // 支持 Excel 粘贴（Tab）和 CSV 引号、双引号转义。拒绝不完整或错列的行。
  function table(text) {
    const lines = text.split(/\r\n?|\n/);
    const sep = lines[0].includes("\t") ? "\t" : ",";
    function split(line, n) {
      const fields = [];
      let field = "", quoted = false, closed = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
          if (ch !== '"') field += ch;
          else if (line[i+1] === '"') { field += '"'; i++; }
          else { quoted = false; closed = true; }
        } else if (ch === sep) {
          fields.push(field.trim()); field = ""; closed = false;
        } else if (ch === '"' && !field && !closed) quoted = true;
        else {
          requireThat(ch !== '"' && (!closed || /\s/.test(ch)), "第 " + n + " 行的引号有误");
          field += ch;
        }
      }
      requireThat(!quoted, "第 " + n + " 行的引号未闭合");
      return fields.concat(field.trim());
    }
    const keys = split(lines.shift(),1).map(k => Object.hasOwn(columns,k) ? columns[k] : null);
    requireThat(keys.every(Boolean) && keys.includes("id") && keys.includes("name") &&
      new Set(keys).size === keys.length, "请使用模板表头，保留排课编号和课程名，不要重复列");
    return lines.map((line,i) => {
      const values = split(line,i+2);
      requireThat(values.length === keys.length, "第 " + (i+2) + " 行列数与表头不同");
      return Object.fromEntries(keys.map((k,j) => [k,values[j]]));
    });
  }
  function parse(raw) {
    requireThat(typeof raw === "string" && new TextEncoder().encode(raw).length <= limit, "课表请控制在 256 KB 以内");
    // 末尾 Tab 也可能是一个空单元格。
    const text = raw.replace(/^\uFEFF/, "").replace(/^[\r\n]+|[\r\n]+$/g,"");
    requireThat(text.trim(), "先粘贴课表，或选择文件");
    if (!/^\s*[\[{]/.test(text)) return {courses: table(text)};
    let data;
    try { data = JSON.parse(text); } catch { throw new Error("JSON 格式有误，请检查引号和逗号"); }
    if (Array.isArray(data)) return {courses:data};
    requireThat(record(data) && Array.isArray(data.courses), "JSON 需要包含 courses 排课数组");
    requireThat(Object.keys(data).every(k => ["courses","termStart","weeks","version"].includes(k)),
      "这里仅接收课表。完整备份请在「我的」单独恢复");
    requireThat(data.version === undefined || data.version === 1, "暂不支持此课表版本");
    return data;
  }

  function validateEntry(row, weeks, periods, index, existing) {
    const str = (v,max=100) => {
      if (v === undefined || v === null) return "";
      requireThat(typeof v === "string" && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v), "文本格式或长度有误");
      return v.trim();
    };
    const prefix = "第 " + (index+1) + " 条排课";
    try {
      requireThat(record(row) && Object.keys(row).every(k => Object.values(columns).includes(k)), "包含模板以外的字段");
      const slot = typeof row.id === "number" && Number.isSafeInteger(row.id) ? String(row.id) : str(row.id,64);
      const old = existing.get(slot);
      const suppliedCode = str(row.code,64);
      const code = suppliedCode || old?.code || "";
      requireThat(validId(slot) && (!code || validId(code)), "需要稳定的排课编号，编号可用文字、数字或 . _ : / -");
      const name = str(row.name);
      requireThat(name, "课程名不能为空");
      if (old && !old.campusEdited && !old.note) {
        const match = suppliedCode && old.code ? suppliedCode === old.code : normalize(name) === normalize(old.name);
        requireThat(match, "排课编号 " + slot + " 原属另一门课，请核对学期或使用不同编号");
      }
      const dayText = typeof row.day === "number" ? row.day : str(row.day,8).replace(/^(星期|周)/,"").replace("天","日");
      const day = number(dayText,7) || [..."一二三四五六日"].indexOf(dayText)+1;
      const start = number(row.start,periods), len = number(row.len,periods);
      const from = number(row.from,weeks), to = number(row.to,weeks);
      requireThat(day, "星期应为一至日或 1 至 7");
      requireThat(start && len && start+len-1 <= periods, "开始节次和连上几节超出作息范围");
      requireThat(from && to && from <= to, "起止周应在第 1 至 " + weeks + " 周内，且先后顺序正确");
      const p = str(row.parity,8) || old?.parity || "all";
      const parity = [["all","每周","全"],["odd","单周","单"],["even","双周","双"]].find(values => values.includes(p))?.[0];
      requireThat(parity && (from !== to || occurs({from,to,parity},from)), "单双周设置有误或没有上课周");
      return {campusSlot:slot, code, name, credits:credit(row.credits) ?? old?.credits ?? null, day, start, len, from, to,
        parity, teacher:str(row.teacher,60) || old?.teacher || "", room:str(row.room) || old?.room || ""};
    } catch(error) { throw new Error(prefix + "，" + error.message); }
  }

  function occurs(c, week) {
    return week >= (c.from || 1) && week <= (c.to || 30) &&
      (c.parity !== "odd" || week%2 === 1) && (c.parity !== "even" || week%2 === 0);
  }
  function overlap(a,b) {
    if (a.day !== b.day || a.start >= b.start+b.len || b.start >= a.start+a.len) return false;
    for (let w=1; w<=30; w++) if (occurs(a,w) && occurs(b,w)) return true;
    return false;
  }

  // 相同课程的多个上课时段只计一次。汇总、手工编辑使用同一分组。
  function courseGroups(courses) {
    const codes = new Map(), groups = new Map();
    for (const c of courses) if (c.code) {
      const name = normalize(c.name);
      if (!codes.has(name)) codes.set(name,new Set());
      codes.get(name).add(c.code);
    }
    for (const c of courses) {
      const name = normalize(c.name), known = codes.get(name);
      const code = c.code || (known?.size === 1 && [...known][0]);
      const key = code ? "code:" + code : "name:" + name;
      if (!groups.has(key)) groups.set(key,{names:new Set(), values:new Set(), members:[]});
      const group = groups.get(key);
      if (!code && known?.size>1) group.ambiguous = true;
      group.members.push(c);
      group.names.add(name);
      if (typeof c.credits === "number" && Number.isFinite(c.credits) && c.credits >= 0 && c.credits <= 30)
        group.values.add(Math.round(c.credits*100));
    }
    return groups;
  }
  function peers(courses, selected) {
    for (const group of courseGroups(courses).values()) {
      if (group.members.includes(selected) && !group.ambiguous && group.names.size===1)
        return group.members.filter(c => c!==selected);
    }
    return [];
  }
  function summary(courses) {
    const groups = courseGroups(courses);
    let units=0, missing=0, inconsistent=0;
    for (const {names,values,ambiguous} of groups.values()) {
      if (ambiguous || names.size>1 || values.size>1) inconsistent++;
      else if (!values.size) missing++;
      else units += [...values][0];
    }
    return {count:groups.size, slots:courses.length, credits:units/100, missing, inconsistent};
  }

  function active(state) {
    const {termStart, weeks, periods} = state.settings;
    const {removed=[], updated=null} = state.timetableV1 || {};
    return {termStart, weeks, periods, courses:state.courses, removed, updated};
  }
  function archives(state) {
    return Array.isArray(state.timetableV1?.archives) ? state.timetableV1.archives : [];
  }
  function validHistory(state) {
    if (!record(state) || !record(state.settings)) return false;
    const data = state.timetableV1;
    if (data !== undefined && (!record(data) || !Array.isArray(data.archives))) return false;
    const dates = new Set();
    for (const term of [active(state), ...archives(state)]) {
      if (!record(term) || !monday(term.termStart) || dates.has(term.termStart) ||
          !Number.isInteger(term.weeks) || !number(term.weeks) ||
          !Array.isArray(term.periods) || !term.periods.length || !term.periods.every(validPeriod) ||
          !Array.isArray(term.removed) || !term.removed.every(validId) || !Array.isArray(term.courses)) return false;
      const slots = new Set(term.removed), ids = new Set();
      for (const c of term.courses) {
        if (!record(c) || typeof c.id !== "string" || !c.id.trim() || /[<>"'&\u0000-\u001f]/.test(c.id) ||
            ids.has(c.id) || typeof c.name !== "string" || !c.name.trim() ||
            !Number.isInteger(c.day) || !number(c.day,7) || !Number.isInteger(c.start) || !Number.isInteger(c.len) ||
            c.start<1 || c.len<1 || c.start+c.len-1>term.periods.length ||
            (c.from!=null && (!Number.isInteger(c.from) || !number(c.from))) ||
            (c.to!=null && (!Number.isInteger(c.to) || !number(c.to))) ||
            (c.from || 1) > (c.to || 30) ||
            (c.parity!=null && !["all","odd","even"].includes(c.parity))) return false;
        if (c.campusSlot !== undefined) {
          if (!validId(c.campusSlot) || slots.has(c.campusSlot)) return false;
          slots.add(c.campusSlot);
        }
        ids.add(c.id);
      }
      dates.add(term.termStart);
    }
    return true;
  }
  function activate(state, target) {
    const switching = target.termStart !== state.settings.termStart;
    const rest = archives(state).filter(t => t.termStart !== target.termStart);
    if (switching) rest.push(active(state));
    const {termStart,weeks,periods,courses,removed,updated} = target;
    return {...state, courses, settings:{...state.settings,termStart,weeks,periods},
      timetableV1:{...state.timetableV1,archives:rest, removed,updated}};
  }
  function switchTerm(state, termStart) {
    const target = archives(state).find(t => t.termStart === termStart);
    requireThat(target && validHistory(state), "没有找到可切换的课表");
    return activate(state,target);
  }
  function remove(state, course) {
    const next = {...state,courses:state.courses.filter(c => c.id !== course.id)};
    if (course.campusSlot) {
      next.timetableV1 = {...state.timetableV1,archives:archives(state),
        removed:[...active(state).removed, course.campusSlot]};
    }
    return next;
  }

  const scheduleFields = ["day","start","len","from","to","parity"];
  const sameSlot = (a,b) => normalize(a.name) === normalize(b.name) &&
    scheduleFields.every(k => (a[k] ?? (k==="parity" ? "all" : null)) === b[k]);
  function preview(state, data, options={}) {
    requireThat(validHistory(state), "现有课表存档不完整，请先导出备份检查");
    requireThat(data.termStart === undefined || options.termStart === undefined || data.termStart === options.termStart,
      "文件的学期起点为 " + String(data.termStart).slice(0,10) + "，与选择的日期不同，请核对");
    requireThat(data.weeks === undefined || options.weeks === undefined || number(data.weeks) === number(options.weeks),
      "文件周数与选择的总周数不同，请核对");
    const termStart = data.termStart === undefined ? (options.termStart ?? state.settings.termStart) : data.termStart;
    const switching = termStart !== state.settings.termStart;
    requireThat(monday(termStart), "请填写有效的学期首周周一日期");
    const target = !switching ? active(state) : archives(state).find(t => t.termStart === termStart) ||
      {termStart, weeks:state.settings.weeks, periods:state.settings.periods.map(p=>({...p})), courses:[], removed:[]};
    const weeks = number(data.weeks === undefined ? (options.weeks ?? target.weeks) : data.weeks);
    requireThat(weeks, "学期总周数应为 1 至 30 的整数");
    requireThat(Array.isArray(data.courses) && data.courses.length && data.courses.length<=300, "一次请导入 1 至 300 条排课");
    const existing = new Map(target.courses.filter(c=>c.campusSlot).map(c=>[c.campusSlot,c]));
    const entries = data.courses.map((r,i) => validateEntry(r,weeks,target.periods.length,i,existing));
    const incoming = new Map(entries.map(c => [c.campusSlot,c]));
    requireThat(incoming.size===entries.length, "排课编号重复，每个上课时段应使用独立编号");
    requireThat(!summary(entries).inconsistent, "同一课程的名称或学分不一致，请核对课程号与学分");

    const changes = [], result = [], removed = new Set(target.removed);
    const recordChange = (kind, before, after, why="") => changes.push({kind,before,after,why});
    for (const old of target.courses) {
      if (!old.campusSlot) { result.push(old); continue; }
      const row = incoming.get(old.campusSlot);
      incoming.delete(old.campusSlot);
      if (old.campusEdited || old.note) {
        recordChange("keep",old,row,"保留手动修改");
        result.push(old);
      } else if (!row) {
        if (options.full === true) recordChange("remove",old,null);
        else { recordChange("keep",old,null,"本次未列出，保留原课"); result.push(old); }
      } else {
        const change = Object.keys(row).some(k => (old[k] ?? null) !== row[k]);
        const next = change ? {...old,...row} : old;
        recordChange(change ? "update" : "same",old,next);
        result.push(next);
      }
    }
    for (const row of incoming.values()) {
      if (removed.has(row.campusSlot)) {
        recordChange("keep",null,row,"已手动删除，不再添加");
      } else if (result.some(c => !c.campusSlot && sameSlot(c,row))) {
        recordChange("keep",null,row,"已有相同的手动排课");
      } else {
        recordChange("add",null,row);
        result.push(row);
      }
    }
    requireThat(result.every(c => !c.to || c.to<=weeks || weeks>=target.weeks),
      "缩短学期会截断保留的排课，请先调整周数");
    const touched = new Set(changes.filter(x => ["add","update"].includes(x.kind)).map(x => x.after));
    for (const a of touched) {
      const conflict = result.find(b => a !== b && overlap(a,b));
      requireThat(!conflict, "排课时间冲突，请核对「" + a.name + "」与「" + conflict?.name + "」的周次和节次");
    }
    requireThat(result.length || !target.courses.length, "本次操作会清空课表，请检查完整课表选项和手动删除记录");
    const totals = summary(result);
    requireThat(totals.inconsistent <= summary(target.courses).inconsistent, "合并后同课学分或课程号不一致，请先核对已有排课");
    const counts = {add:0,update:0,remove:0,same:0,keep:0};
    changes.forEach(change => counts[change.kind]++);
    const changed = Boolean(counts.add || counts.update || counts.remove || switching || weeks !== target.weeks);
    return {baseline:JSON.stringify(state),changes,counts,switching,changed,manual:target.courses.filter(c=>!c.campusSlot).length,
      summary:totals, target:{...target,weeks,courses:result}};
  }
  function apply(state, plan, makeId, updated) {
    requireThat(JSON.stringify(state) === plan.baseline, "数据已变更，请返回重新预览");
    if (!plan.changed) return state;
    const courses = plan.target.courses.map((c,i) => c.id ? c : {...c,id:makeId(),color:i%8,note:""});
    const next = activate({...state,demo:false},{...plan.target,courses,updated});
    requireThat(validHistory(next), "排课编号异常，未改动现有数据");
    return next;
  }
  return {limit,template,parse,credit,summary,peers,preview,apply,occurs,overlap,validHistory,validPeriod,archives,switchTerm,remove,validId};
})();
