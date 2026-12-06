const fs=require('fs'),vm=require('vm'),assert=require('assert');
const src=fs.readFileSync('src/services/slideEditor.js','utf8'),start=src.indexOf('  function bindShortWords('),end=src.indexOf('  function badgeInk(',start),badgeStart=src.indexOf('  function createBadgeLayout() {'),badgeEnd=src.indexOf('  const badgeLayout=createBadgeLayout();',badgeStart);
const box={font:()=> '11px Arial',graphemeSegmenter:null};vm.createContext(box);vm.runInContext(src.slice(start,end)+src.slice(badgeStart,badgeEnd)+';globalThis.badge=createBadgeLayout()',box);
const ctx={measureText:s=>({width:[...String(s)].length,actualBoundingBoxAscent:0,actualBoundingBoxDescent:1}),save(){},restore(){}};
const normalized=rows=>Array.from(rows,x=>String(x).replace(/\u00a0/g,' '));
assert.deepEqual(normalized(box.splitLines(ctx,'работа в заявке',10)),['работа','в заявке']);
assert.deepEqual(normalized(box.splitLines(ctx,'и в заявке',9)),['и','в заявке']); // Pair is wider than line; fallback still fits.
assert.deepEqual(normalized(box.splitLines(ctx,'работа в заявке',20)),['работа в заявке']);
assert.deepEqual(normalized(box.splitLines(ctx,'СЛОВО И дело',8)),['СЛОВО','И дело']);
assert.deepEqual(normalized(box.splitLines(ctx,'в\nзаявке',20)),['в','заявке']);
const measured=box.badge.measure(ctx,{title:'работа в заявке',body:'работа в заявке',available:10,pad:0,titleSize:11,bodySize:11,badges:[]});
assert.deepEqual(normalized(measured.titleLines),['работа','в заявке']);assert.deepEqual(normalized(measured.bodyLines),['работа','в заявке']);
assert.equal(box.bindShortWords('текст в заявке'),'текст в\u00a0заявке');console.log('PASS short words stay with next word in titles and flowing descriptions; narrow fallback and newlines');
