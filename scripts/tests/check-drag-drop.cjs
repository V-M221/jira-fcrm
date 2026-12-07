const fs=require('fs'),vm=require('vm'),assert=require('assert');
const src=fs.readFileSync('src/services/slideEditor.js','utf8');
const group=(id,children=[])=>({id,type:'group',children}),card=(id,type='card')=>({id,type,title:id});
const inner=card('inner','island'),a=group('a',[inner]),b=group('b'),outside=card('outside');
const state={doc:{columns:[[a,outside],[b]]},selected:null,activeTableRow:null,saves:0,save(){this.saves++;},render(){}};
state.find=function find(id){function visit(list,column,parent,depth){for(let index=0;index<list.length;index++){let item=list[index];if(item.id===id)return {item,list,index,column,parent,depth};if(item.type==='group'){let result=visit(item.children,column,item,depth+1);if(result)return result;}}return null;}for(let col=0;col<state.doc.columns.length;col++){let result=visit(state.doc.columns[col],col,null,0);if(result)return result;}return null;};
state.save=()=>state.saves++;vm.createContext(state);vm.runInContext(src.slice(src.indexOf('  function dropElement('),src.indexOf('  function canvasHit(')),state);
assert(state.dropElement('inner','b',null,false,true));assert.equal(b.children[0].id,'inner');assert(state.dropElement('a','b',null,false,true));assert(!state.dropElement('b','a',null,false,true));assert(state.dropElement('outside',null,1));assert.equal(state.doc.columns[1][1].id,'outside');assert(state.dropElement('inner',null,0));assert.equal(state.doc.columns[0][0].type,'card');assert.equal(state.saves,4);console.log('PASS drag drop preserves items, rejects cycles and moves between groups and columns');
