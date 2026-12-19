import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {norm,cityKey,normalizeEvent,COUNTRIES,GENRES} from '../js/model.js';

// Exercise the real render functions with a synthetic DOM and fixed time;
// no startup, network access, user data or external services.
const source=readFileSync(new URL('../js/app.js',import.meta.url),'utf8')
  .replace(/^import .*;\s*$/gm,'').replace(/\binit\(\);\s*$/,'');
const today='2026-12-19';
const now=Date.parse(today+'T12:00:00Z');
class FixedDate extends Date{static now(){return now;}}
class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.className='';this._text='';this.classList={add:n=>{this.className+=' '+n;}};}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;this._text='';}
  set textContent(value){this._text=String(value);this.children=[];}
  get textContent(){return this._text+this.children.map(n=>n.textContent).join(' ');}
  addEventListener(){}
  setAttribute(){}
  querySelector(selector){
    const matches=selector.startsWith('#')?this.id===selector.slice(1):this.className.split(/\s+/).includes(selector.slice(1));
    if(matches)return this;
    for(const child of this.children){const found=child.querySelector(selector);if(found)return found;}
    return null;
  }
}
function view({feed={},country='NL',collection='deciding',search=''}={}){
  const app=new Element('main'),input=new Element('input');
  const ctx=vm.createContext({
    Date:FixedDate,norm,cityKey,normalizeEvent,COUNTRIES,GENRES,dateToday:()=>today,
    document:{querySelector:s=>s==='#app'?app:s==='#import-file'?input:s==='#dialog-root'?new Element('div'):app.querySelector(s),
      createElement:t=>new Element(t),createDocumentFragment:()=>new Element('fragment')},
    localStorage:{getItem:()=>JSON.stringify({profile:{name:'Friend',country,city:'Utrecht',genres:[],artists:[]},saved:{},archive:[]})},
    testFeed:feed,testCollection:collection,testSearch:search,console
  });
  vm.runInContext(source+'\nObject.assign(catalog,testFeed); collection=testCollection; searchText=testSearch; renderTonight();',ctx);
  return {notice:app.querySelector('.notice').textContent,list:app.querySelector('#listing').textContent};
}
const event=(country,date=today)=>({id:country+date,artist:'Test Band',country,city:'Elsewhere',date});
const fresh={loaded:true,updatedAt:today+'T10:00:00Z',events:[],coverage:{}};

test('loading and a feed failure do not claim there are no indexed shows',()=>{
  const loading=view({collection:'all'});
  assert.match(loading.notice,/loading shared concert catalogue/i);
  assert.match(loading.list,/loading/i);
  const failed=view({collection:'all',feed:{error:'HTTP 503'}});
  assert.match(failed.notice,/unavailable.*manual concerts/i);
  assert.match(failed.list,/unavailable/i);
  assert.doesNotMatch(failed.list,/no listings/i);
});

test('fresh catalogue states the limited shared search and counts upcoming listings only',()=>{
  const {notice}=view({feed:{...fresh,events:[event('NL'),event('GR'),event('NL','2026-12-18')]}});
  assert.match(notice,/shared catalogue/i);
  assert.match(notice,/Netherlands: 1 upcoming indexed/i);
  assert.match(notice,/2 total upcoming/i);
  assert.match(notice,/not a live artist search/i);
  assert.match(notice,/not exhaustive/i);
  assert.doesNotMatch(notice,/may be stale/i);
});

test('old and unknown publication timestamps have honest distinct messages',()=>{
  const old=view({feed:{...fresh,updatedAt:'2026-12-17T11:00:00Z'}});
  assert.match(old.notice,/may be stale/i);
  for(const updatedAt of [null,'nonsense','2026-12-20T10:00:00Z']){
    const unknown=view({feed:{...fresh,updatedAt}});
    assert.match(unknown.notice,/publication time unknown/i);
    assert.doesNotMatch(unknown.notice,/invalid date|may be stale/i);
  }
});

test('Greek source warning is visible even with existing Greek concerts',()=>{
  const {notice}=view({country:'GR',feed:{...fresh,events:[event('GR')],coverage:{greeceFeedError:'timeout',gagarinWarning:'timeout'}}});
  assert.match(notice,/Greece: 1 upcoming indexed/i);
  assert.match(notice,/Greek source coverage incomplete/i);
  assert.doesNotMatch(notice,/timeout/);
});

test('NL/BE gaps are visible, Greek warnings stay scoped and other countries are limited',()=>{
  const feed={...fresh,coverage:{datesUnavailable:3,festivalIncomplete:true,rockingWarning:'timeout'}};
  const {notice}=view({feed});
  assert.match(notice,/3 agenda dates unavailable/i);
  assert.match(notice,/festival coverage unconfirmed/i);
  assert.doesNotMatch(notice,/Greek source coverage incomplete/i);
  assert.match(view({country:'DE',feed:fresh}).notice,/regular coverage focuses on NL, BE and GR/i);
});

test('empty loaded catalogue and search are described separately from unavailable sources',()=>{
  assert.match(view({feed:fresh,collection:'all'}).list,/no indexed listings/i);
  assert.match(view({feed:fresh,collection:'all',search:'Test Band'}).list,/no matching listings/i);
  const empty=view({feed:fresh});
  assert.match(empty.list,/check current catalogue/i);
  assert.doesNotMatch(empty.list,/look for more matches/i);
});
