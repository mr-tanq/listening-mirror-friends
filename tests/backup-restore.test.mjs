import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {normalizeEvent,COUNTRIES,GENRES} from '../js/model.js';

// Execute the actual browser import handler with the real model helpers,
// but stub rendering and skip unrelated startup and network activity.
const appSource=readFileSync(new URL('../js/app.js',import.meta.url),'utf8')
  .replace(/^import .*;\s*$/gm,'')
  .replace(/\binit\(\);\s*$/,'');
const key='lm_friends_v1';
const previous={version:1,profile:{name:'Existing',country:'NL',city:'Utrecht'},
  saved:{'old-show':{status:'going',event:{id:'old-show',artist:'Existing Band',date:'2027-01-01'}}},archive:[{id:'old',artist:'Old Artist',date:'2025-01-01'}],pendingDeciding:false};
const backup={app:'Listening Mirror Live',profile:{name:'Restored',country:'NL',city:'Amsterdam',genres:['Metal'],artists:['New Artist']},saved:{'new-show':{status:'deciding',event:{id:'new-show',artist:'New Band',date:'2027-01-02'}}},archive:[{id:'new',artist:'New Artist',date:'2026-01-01'}]};

function setup({failWrite=false,accept=true}={}){
  let stored=JSON.stringify(previous),change,context;
  const alerts=[],writes=[],renders=[];
  const fileInput={value:'file',files:[],addEventListener(type,fn){assert.equal(type,'change');change=fn;}};
  const storage={
    getItem(k){assert.equal(k,key);return stored;},
    setItem(k,value){
      assert.equal(k,key);
      writes.push({value,state:JSON.parse(vm.runInContext('JSON.stringify(state)',context))});
      if(failWrite)throw new Error('Storage quota exceeded');
      stored=value;
    }
  };
  context=vm.createContext({
    normalizeEvent,COUNTRIES,GENRES,localStorage:storage,
    document:{querySelector:selector=>selector==='#import-file'?fileInput:{}},
    alert:message=>alerts.push(message),confirm:()=>accept,console,
    recordRender:()=>renders.push({stored:JSON.parse(stored),state:JSON.parse(vm.runInContext('JSON.stringify(state)',context))})
  });
  vm.runInContext(appSource+'\nrender = recordRender;',context,{filename:'app.js'});
  return {
    alerts,writes,renders,
    current:()=>JSON.parse(vm.runInContext('JSON.stringify(state)',context)),
    stored:()=>JSON.parse(stored),
    async importData(data){fileInput.files=[{size:100,text:async()=>JSON.stringify(data)}];await change();}
  };
}

test('failed backup storage leaves current memory and persisted profile intact, without false success',async()=>{
  const h=setup({failWrite:true});
  await h.importData(backup);
  assert.equal(h.writes.length,1);
  assert.deepEqual(h.current(),previous);
  assert.deepEqual(h.stored(),previous);
  assert.equal(h.renders.length,0);
  assert.equal(h.alerts.length,1);
  assert.match(h.alerts[0],/could not restore backup/i);
  assert.doesNotMatch(h.alerts[0],/your backup is restored/i);
});

test('successful restore saves before replacing memory, then renders and reports success',async()=>{
  const h=setup();
  await h.importData(backup);
  assert.equal(h.writes.length,1);
  assert.deepEqual(h.writes[0].state,previous);
  assert.equal(h.current().profile.name,'Restored');
  assert.equal(h.current().archive[0].id,'new');
  assert.equal(h.current().saved['new-show'].status,'deciding');
  assert.deepEqual(h.current(),h.stored());
  assert.deepEqual(h.renders,[{stored:h.stored(),state:h.stored()}]);
  assert.deepEqual(h.alerts,['Your backup is restored.']);
});

test('cancelling restore performs no write and preserves current state',async()=>{
  const h=setup({accept:false});
  await h.importData(backup);
  assert.equal(h.writes.length,0);
  assert.deepEqual(h.current(),previous);
  assert.deepEqual(h.stored(),previous);
  assert.equal(h.renders.length,0);
  assert.deepEqual(h.alerts,[]);
});

test('invalid backup format never writes or replaces current state',async()=>{
  const h=setup();
  await h.importData({...backup,app:'wrong'});
  assert.equal(h.writes.length,0);
  assert.deepEqual(h.current(),previous);
  assert.deepEqual(h.stored(),previous);
  assert.equal(h.renders.length,0);
  assert.match(h.alerts[0],/invalid listening mirror live backup format/i);
});
