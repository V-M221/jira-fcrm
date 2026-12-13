const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync(process.argv[2]||'ext/background.js','utf8');
const build=vm.runInNewContext(code.slice(code.indexOf('const completeDeepseekChat ='),code.indexOf('function discussionError('))+';completeDeepseekChat',{URL,AbortController,AbortSignal,TextEncoder});
const url='https://chatzone.o3t.ru/ozon/pl/12345678901234567890123456';
const preview=async data=>JSON.parse(JSON.parse(await build('FCRM','thread','',JSON.stringify({componentName:'CRM',issueTypeName:'Task',...data}),'',undefined,'',true)).user);
(async()=>{
 const mixed=await preview({urls:[url],sourceIssueKeys:['OB-5']});
 assert.equal(mixed.sourceIssues[0].key,'OB-5');
 assert.equal(mixed.sources.length,1);
 assert.equal((await preview({urls:[],sourceIssueKeys:['OB-5']})).sources.length,0);
 assert.equal((await preview({urls:[url]})).sources.length,1);
 await assert.rejects(preview({urls:[]}));
 await assert.rejects(preview({urls:['https://example.org'],sourceIssueKeys:['OB-5']}));
 console.log('Mixed prompt OK');
})();
