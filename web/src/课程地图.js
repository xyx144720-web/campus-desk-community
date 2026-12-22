"use strict";
// Community edition contains no prefilled school curriculum. All plan entries are user-entered.
const Curriculum = (() => {
  const categories = [["通识必修",null],["通识选修",null],["学科基础",null],["专业必修",null],["专业选修",null],["实践教学",null]];
  const validText=s=>typeof s==="string"&&s.trim().length>0&&s.length<=120&&!/[<>\u0000-\u001f]/.test(s);
  const validCredits=n=>typeof n==="number"&&Number.isFinite(n)&&n>0&&n<=30&&Math.round(n*100)===Math.round(n*10000)/100;
  function plan(state) {
    const data=state?.curriculumV1||{};
    const goal=typeof data.goal==="number"&&Number.isFinite(data.goal)&&data.goal>0&&data.goal<=1000?data.goal:null;
    const entries=new Map();
    for(const c of Array.isArray(data.courses)?data.courses:[]) {
      if(!c||!validText(c.name)||!validCredits(c.credits)||!Number.isInteger(c.term)||c.term<1||c.term>8||
           !Number.isInteger(c.category)||c.category<0||c.category>=categories.length)continue;
      entries.set(c.name,{name:c.name,credits:c.credits,term:c.term,category:c.category});
      if(entries.size>=500)break;
    }
    const catalog=[...entries.values()];
    const terms=Array.from({length:8},(_,i)=>{
      const courses=catalog.filter(c=>c.term===i+1);
      const subtotal=Math.round(courses.reduce((s,c)=>s+c.credits,0)*100)/100;
      return {label:"第"+(i+1)+"学期",period:"自定义",number:i+1,header:subtotal,subtotal,courses};
    });
    return {title:"我的课程地图",source:"个人手动建立 · 以学校认定为准",goal,terms,categories,extra:[],catalog,byName:entries};
  }
  function earned(entries,byName) {
    const records=new Map(),sums=categories.map(()=>0);
    if(Array.isArray(entries))for(const e of entries) {
      if(!e||e.source!=="transcript"||!byName?.has(e.name)||!Number.isInteger(e.units)||e.units<=0||e.units>3000||
        typeof e.date!=="string"||!/^\d{4}-\d\d-\d\d$/.test(e.date))continue;
      const d=new Date(e.date+"T00:00:00Z"); if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==e.date)continue;
      records.set(e.name,e);
    }
    let total=0; for(const {name,units} of records.values()){total+=units;sums[byName.get(name).category]+=units;}
    return {records,total:records.size?total/100:null,sums:sums.map(n=>n/100)};
  }
  return {plan,earned,validText,validCredits};
})();
