const fs=require('fs'),vm=require('vm'),assert=require('assert');
const src=fs.readFileSync('src/services/slideEditor.js','utf8');const start=src.indexOf('  function createLinkVisuals() {'),end=src.indexOf('  const linkVisuals=createLinkVisuals();',start);
const context={URL,actualLinkType:x=>x.type,textOnlyLink:x=>x.variant==='text',taskStatusShape:x=>x.shape || 'dot'};vm.createContext(context);vm.runInContext(src.slice(src.indexOf('  function markedSetting('),src.indexOf('  const CALENDAR_VIEW_KEY='))+';globalThis.linkCompositionSetting=linkCompositionSetting;',context);const helper=src.slice(src.indexOf('  function bindShortWords('),src.indexOf('  function splitLines('));vm.runInContext(helper+src.slice(start,end)+';globalThis.visuals=createLinkVisuals()',context);
const ctx={save(){},restore(){},measureText(s){return {width:String(s).length*8,actualBoundingBoxAscent:10,actualBoundingBoxDescent:3}}};
const items=[{id:'one',type:'jira',label:'One',url:'https://example.com/1',variant:'compact'},{id:'two',type:'figma',label:'Two',url:'https://example.com/2',variant:'compact'}];
const horizontal=context.visuals.measureLinks(ctx,items,400,{grouped:true,layout:'horizontal'}),vertical=context.visuals.measureLinks(ctx,items,400,{grouped:true,layout:'vertical'}),narrow=context.visuals.measureLinks(ctx,items,100,{grouped:true,layout:'horizontal'});
assert.equal(horizontal.ops[0].stroke,undefined);assert.equal(vertical.ops[0].stroke,undefined);assert(horizontal.ops.some((op,i)=>i>0 && op.kind==='rect' && op.w===1),'vertical separator remains');assert(vertical.ops.some((op,i)=>i>0 && op.kind==='rect' && op.h===1),'horizontal separator remains');assert.equal(horizontal.rows.length,2);assert.equal(horizontal.rows[0].hit.y,horizontal.rows[1].hit.y);assert(horizontal.rows[0].hit.x+horizontal.rows[0].hit.w<=horizontal.rows[1].hit.x);assert(vertical.rows[0].hit.y<vertical.rows[1].hit.y);assert(narrow.rows[0].hit.y<narrow.rows[1].hit.y);assert.equal(horizontal.links[0].url,'https://example.com/1');assert.equal(horizontal.links[1].url,'https://example.com/2');console.log('PASS grouped links: horizontal, vertical, wrapping and independent URLs');

const tasks=[{id:'a',label:'Новая задача',status:'В работе',shape:'badge',color:'#2559f6',showNumber:false,contentLayout:'horizontal',url:'https://example.com/a'},{id:'b',label:'Другая задача',status:'DONE',shape:'badge',color:'#aaff66',showNumber:false,contentLayout:'vertical',url:'https://example.com/b'}];
for(const grouped of [false,true]){const layout=context.visuals.measureStatuses(ctx,tasks,500,{grouped});const boxes=layout.ops.filter(op=>op.kind==='rect' && ['#2559f6','#aaff66'].includes(op.fill));assert.equal(boxes.length,2);for(const box of boxes)assert.equal(box.h,20);const texts=layout.ops.filter(op=>op.kind==='text' && ['В работе','DONE'].includes(op.text));assert.equal(texts.length,2);for(const text of texts)assert.equal(text.size,11);assert.equal(layout.links.length,2);}
console.log('PASS task badges: 20px high, 11px text, horizontal and vertical, individual and grouped');

for(const variant of ['prominent','compact','text']){
 const link={id:variant,type:'jira',label:'',url:'https://example.com',variant};
 for(const badgeRow of [false,true]){
  const layout=context.visuals.measureLinks(ctx,[link],400,{layout:'horizontal',badgeRow});
  assert.equal(layout.rows[0].h,20,`${variant}: row height`);
  assert.equal(layout.links[0].hit.h,20,`${variant}: clickable height`);
  for(const op of layout.ops.filter(op=>op.kind==='text'))assert.equal(op.size,11,`${variant}: font size`);
  if(variant!=='text')assert(layout.ops.some(op=>op.kind==='rect' && op.h===20),`${variant}: visible background`);
 }
}
console.log('PASS links: 20px high, 11px text, all variants and placements');
for(const variant of ['prominent','compact','text']){
 const item={id:'full',type:'figma',label:'Макет',url:'https://example.com/design',status:'Готово',statusVisible:true,statusColorMode:'explicit',statusColor:'#008800',variant};
 const full=context.visuals.measureLinks(ctx,[item],500,{layout:'horizontal'});
 assert.equal(full.rows[0].h,20,`${variant}: label and status fit one line`);
 assert.equal(full.links[0].url,'https://example.com/design');
 const values=full.ops.filter(op=>op.kind==='text').map(op=>op.text);
 assert(values.includes('Макет') && values.includes('Готово'),`${variant}: label and status retained`);
}
console.log('PASS links: labels, statuses and destinations retained');
for(const shape of ['dot','badge']){
 const task={id:shape,label:'Новая задача',status:'В работе',shape,color:'#2559f6',showNumber:false,contentLayout:'horizontal'};
 const layout=context.visuals.measureStatuses(ctx,[task],500,{grouped:true});
 const status=layout.ops.find(op=>op.kind==='text' && op.text==='В работе');assert.equal(status.size,11,`${shape}: consistent status font size`);
}
console.log('PASS task status font is consistent across dot and badge');
for(const grouped of [false,true])for(const shape of ['dot','badge'])for(const contentLayout of ['vertical','horizontal']){
 const task={id:'hidden',label:'Задача',status:'Секретный статус',statusVisible:false,shape,color:'#2559f6',showNumber:false,contentLayout,url:'https://example.com/hidden'};
 const layout=context.visuals.measureStatuses(ctx,[task],500,{grouped});assert(!layout.ops.some(op=>op.kind==='text' && op.text.includes('Секретный')));assert(!layout.ops.some(op=>op.kind==='circle'));assert(!layout.ops.some(op=>op.kind==='rect' && op.fill==='#2559f6'));assert.equal(layout.links[0].url,'https://example.com/hidden');assert(!layout.links[0].label.includes('Секретный'));const visible=context.visuals.measureStatuses(ctx,[{...task,statusVisible:true}],500,{grouped});if(contentLayout==='vertical')assert(layout.height<visible.height,'hidden status leaves no vertical gap');
}
console.log('PASS hidden task status retains link and consumes no status row');
for(const grouped of [false,true]){
 const link={id:'pin',type:'jira',label:'Задача',url:'https://example.com/1',variant:'compact',jiraIconOnly:true,status:'OnDev',statusVisible:true,statusColorMode:'explicit',statusColor:'#0052CC',statusPlacement:'right'};
 const layout=context.visuals.measureLinks(ctx,[link],400,{layout:'vertical',grouped});assert(layout.ops.some(op=>op.kind==='jira-icon'));assert(!layout.ops.some(op=>op.kind==='text' && op.text==='Jira'));assert(layout.ops.some(op=>op.kind==='text' && op.text==='Задача'));const status=layout.ops.find(op=>op.kind==='rect' && op.fill==='#0052CC');assert(status);assert(Math.abs(status.x+status.w-(grouped?390:400))<.01);assert.equal(layout.links[0].url,link.url);
}
const badgeOnly=context.visuals.measureLinks(ctx,[{id:'icon',type:'jira',label:'',url:'https://example.com',jiraIconOnly:true,variant:'compact'}],400,{layout:'horizontal',badgeRow:true});assert(badgeOnly.ops.some(op=>op.kind==='jira-icon'));assert(!badgeOnly.ops.some(op=>op.kind==='text' && op.text==='Jira'));console.log('PASS Jira icon-only, pinned status and grouped positions');
const alignment=context.visuals.measureLinks(ctx,[{id:'align',type:'jira',label:'Задача',url:'https://example.com',variant:'compact',jiraIconOnly:true,status:'OnDev',statusVisible:true,statusColorMode:'explicit',statusColor:'#0052CC',statusPlacement:'right'}],400,{layout:'vertical',grouped:true});const iconOp=alignment.ops.find(op=>op.kind==='jira-icon'),statusRect=alignment.ops.find(op=>op.kind==='rect' && op.fill==='#0052CC');assert(Math.abs(iconOp.y+iconOp.size/2-(statusRect.y+statusRect.h/2))<.01);console.log('PASS Jira icon and status vertically centered');

const compositionKind='fcrm-slide-editor/link-composition/v1';
for(const badgeRow of [false,true])for(const choice of ['auto','merged','separate']){
 const link={id:'composition',type:'jira',label:'FCRM-42',url:'https://example.com/42',status:'В работе',statusColorMode:'explicit',statusColor:'#0052cc',variant:'compact'};
 if(choice!=='auto')link.fcrmSlideEditorLinkComposition={kind:compositionKind,value:choice};
 const actual=context.visuals.measureLinks(ctx,[link],400,{layout:badgeRow?'horizontal':'vertical',badgeRow});
 const merged=choice==='merged' || (choice==='auto' && badgeRow);
 const texts=actual.ops.filter(op=>op.kind==='text').map(op=>op.text.replace(/\u00a0/g,' '));
 if(merged){assert(texts.some(text=>text.includes('FCRM-42') && text.includes('В работе')));assert(!actual.ops.some(op=>op.kind==='rect' && op.fill==='#0052cc'));}
 else{assert(texts.includes('FCRM-42'));assert(texts.includes('В работе'));assert(actual.ops.some(op=>op.kind==='rect' && op.fill==='#0052cc'));}
 assert.equal(actual.links[0].url,link.url);
}
const foreign={fcrmSlideEditorLinkComposition:{kind:'foreign',value:'merged'},fcrmSlideEditorLinkComposition2:{kind:compositionKind,value:'separate'}};
assert.equal(context.linkCompositionSetting(foreign),'separate');
console.log('PASS link composition: independent of position, legacy defaults, status color and URL');
for(const grouped of [false,true]){
 const link={id:'long',type:'jira',label:'Очень длинное название задачи которое должно аккуратно переноситься на несколько строк',url:'https://example.com/long',variant:'compact',jiraIconOnly:true,status:'OnDev',statusVisible:true,statusColorMode:'explicit',statusColor:'#0052CC',statusPlacement:'right'};
 const layout=context.visuals.measureLinks(ctx,[link],300,{layout:'vertical',grouped});const icon=layout.ops.find(op=>op.kind==='jira-icon'),status=layout.ops.find(op=>op.kind==='rect' && op.fill==='#0052CC'),texts=layout.ops.filter(op=>op.kind==='text' && op.text!=='OnDev');assert(icon && status && texts.length>1);assert(Math.abs(icon.y+icon.size/2-(status.y+status.h/2))<.01);assert(texts.every(op=>op.x<status.x));assert.equal(layout.links[0].url,link.url);
}
console.log('PASS long link wraps between icon and pinned status');
const square=context.visuals.measureLinks(ctx,[{id:'square',type:'jira',label:'Задача',url:'https://example.com',variant:'compact',jiraIconOnly:true}],400,{layout:'vertical'});const mark=square.ops.find(op=>op.kind==='jira-icon'),background=square.ops.find(op=>op.kind==='rect' && mark.x>=op.x && mark.x+mark.size<=op.x+op.w && mark.y>=op.y && mark.y+mark.size<=op.y+op.h);assert(background);assert.equal(background.w,background.h);console.log('PASS issue icon badge is square');
for(const grouped of [false,true])for(const contentLayout of ['vertical','horizontal']){const task={id:'with-description',label:'Задача',description:'Дополнительное описание задачи',status:'В работе',statusVisible:true,showNumber:true,contentLayout};const withDescription=context.visuals.measureStatuses(ctx,[task],400,{grouped});const without=context.visuals.measureStatuses(ctx,[{...task,description:''}],400,{grouped});assert(withDescription.height>without.height);assert(withDescription.ops.some(op=>op.kind==='text' && op.text.replace(/\u00a0/g,' ').includes('Дополнительное')));assert(withDescription.ops.some(op=>op.kind==='text' && op.text.replace(/\u00a0/g,' ')==='В работе'));}console.log('PASS optional task description in both layouts');
const issueImage={};const unframed=context.visuals.measureLinks(ctx,[{id:'type-icon',type:'jira',label:'Задача',url:'https://example.com',variant:'compact',jiraIconOnly:true,appearance:'neutral',issueIconImage:issueImage}],400,{layout:'vertical'});const issueOp=unframed.ops.find(op=>op.kind==='issue-icon');assert(issueOp && issueOp.image===issueImage);assert.equal(issueOp.size,20);assert(!unframed.ops.some(op=>op.kind==='rect' && op.x===issueOp.x && op.y===issueOp.y && op.w===issueOp.size && op.h===issueOp.size));console.log('PASS issue-type icon has no extra frame');
