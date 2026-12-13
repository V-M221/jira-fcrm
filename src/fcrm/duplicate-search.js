// Pagination is internal to the dashboard. Never accept JQL or candidate text from the popup.
async function loadDuplicatePages(endpoint,read){
  const issues=[],seen=new Set();
  let total;
  try{
    while(true){
      const startAt=issues.length;
      const {data}=await read(endpoint,{startAt});
      if(!Array.isArray(data?.issues)||(data.startAt!==undefined&&data.startAt!==startAt))break;
      if(Number.isSafeInteger(data.total)&&data.total>=0)total=data.total;
      if(!data.issues.length){
        if(total===undefined||startAt===total)return {issues,partial:false};
        break;
      }
      const before=seen.size;
      for(const row of data.issues)seen.add(row?.key);
      if(before===seen.size)break;
      issues.push(...data.issues);
      if(issues.length>=total)return {issues,partial:issues.length!==total||seen.size!==total};
    }
  }catch{/* Preserve pages that were read successfully. */}
  return issues.length?{issues,partial:true}:null;
}

const duplicateJobs=new Map();
async function runFcrmPage(tabId,{issueKey,cursor},run){
  let job,result;
  if(!cursor){
    const data=await run({collect:true});
    if(typeof data==='string')return data;
    const direct=new Set(data.confirmed.map(x=>x.key));
    const remaining=data.candidates.filter(x=>!direct.has(x.key));
    job={tabId,issueKey,remaining,source:data.source,total:direct.size+remaining.length};
    result={items:data.confirmed,checked:direct.size,coverage:data.coverage};
  }else{
    job=duplicateJobs.get(cursor);
    if(!job||job.tabId!==tabId||job.issueKey!==issueKey)throw Error('Повторите поиск дублей.');
    clearTimeout(job.timer);
    duplicateJobs.delete(cursor);
    // Each group fits the model's ten-result contract even if every issue matches.
    const candidates=job.remaining.splice(0,10);
    result=JSON.parse(await run({source:job.source,candidates}));
  }
  if(job.remaining.length&&result.coverage!=='unavailable'){
    const next=crypto.randomUUID();
    duplicateJobs.set(next,job);
    job.timer=setTimeout(()=>duplicateJobs.delete(next),90000);
    result.next=next;
  }
  return JSON.stringify({...result,total:job.total});
}
