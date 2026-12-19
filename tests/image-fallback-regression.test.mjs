import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {normalizeEvent,norm,cityKey} from '../js/model.js';
import {verifiedArtistPhoto,resolveConcertImage,resolveConcertImageBackups} from '../js/artist-images.js';

// Exercise the real browser artwork and saved-event functions, without
// starting the application, loading images or touching any user's storage.
const source=readFileSync(new URL('../js/app.js',import.meta.url),'utf8')
 .replace(/^import .*;\s*$/gm,'').replace(/\binit\(\);\s*$/,'');
const photo='https://cdn-images.dzcdn.net/images/artist/3780a546a18503f1ca1e67358750847e/1000x1000-000000-80-0-0.jpg';
const placeholder='https://cdn-images.dzcdn.net/images/artist/d41d8cd98f00b204e9800998ecf8427e/1000x1000-000000-80-0-0.jpg';
const poster='https://venue.example/reviewed-poster.jpg';
const credit={text:'Photo via Deezer',url:'https://www.deezer.com/artist/123'};
const oldCredit={text:'Old image credit',url:'https://venue.example/old-credit'};
const event=(extra={})=>normalizeEvent({id:'show-1',artist:'Test Band',date:'2027-01-01',
 city:'Utrecht',country:'NL',venue:'Test Venue',source:'podiuminfo',...extra});
const cache={artists:{'test band':{image:photo,source:'deezer',credit}}};

function setup({images=cache,saved={}}={}){
 const writes=[];
 const ctx=vm.createContext({
  norm,cityKey,normalizeEvent,verifiedArtistPhoto,resolveConcertImage,resolveConcertImageBackups,
  document:{querySelector:()=>({addEventListener(){}})},
  localStorage:{getItem:()=>JSON.stringify({saved}),setItem:(_,value)=>writes.push(JSON.parse(value))},
  testImages:images,console
 });
 vm.runInContext(source+'\nartistImages=testImages;',ctx,{filename:'app.js'});
 return {
  artwork(input){ctx.input=input;return JSON.parse(JSON.stringify(vm.runInContext('withArtwork(input)',ctx)));},
  refresh(events){ctx.events=events;vm.runInContext('refreshSavedArtwork(events)',ctx);},
  saved(){return JSON.parse(vm.runInContext('JSON.stringify(state.saved)',ctx));},
  writes
 };
}
test('discard rejected legacy artist photo and promote the current verified portrait with its own credit',()=>{
 const h=setup();
 for(const image of [placeholder,'https://unverified.example/not-the-band.jpg']){
  const current=h.artwork(event({image,imageKind:'artist-photo',imageSource:'old-provider',imageCredit:oldCredit}));
  assert.equal(current.image,photo);
  assert.equal(current.imageKind,'artist-photo');
  assert.deepEqual(current.imageCredit,credit);
  assert.notEqual(current.imageSource,'old-provider');
  assert.ok(!current.imageFallback);
 }
});
test('unlabelled empty provider thumbnail is not treated as an event poster',()=>{
 const input=event({image:placeholder,imageCredit:oldCredit});
 const current=setup().artwork(input);
 assert.equal(current.image,photo);
 assert.deepEqual(current.imageCredit,credit);
 const missing=setup({images:{artists:{}}}).artwork(input);
 assert.equal(missing.image,'');
 assert.ok(!missing.imageCredit);
});
test('rejected or formerly verified photo without a current approved alternative uses editorial fallback',()=>{
 const h=setup({images:{artists:{}}});
 for(const image of [placeholder,photo,'https://unverified.example/not-the-band.jpg']){
  const current=h.artwork(event({image,imageKind:'artist-photo',imageCredit:oldCredit,
   imageFallback:photo,imageFallbackKind:'artist-photo',imageFallbackCredit:oldCredit}));
  assert.equal(current.image,'');
  assert.ok(!current.imageCredit);
  assert.ok(!current.imageFallback);
  assert.deepEqual(current.imageAlternates,[]);
 }
});
test('a valid event poster keeps its credit and existing verified backup ordering',()=>{
 const current=setup().artwork(event({image:poster,imageKind:'event-poster',imageSource:'venue',imageCredit:oldCredit}));
 assert.equal(current.image,poster);
 assert.equal(current.imageSource,'venue');
 assert.deepEqual(current.imageCredit,oldCredit);
 assert.equal(current.imageFallback,photo);
 assert.deepEqual(current.imageFallbackCredit,credit);
});
test('saved photo refresh moves the image kind, source and attribution with the URL, without changing user choices',()=>{
 const saved={status:'going',suggested:true,suggestionReason:'Favourite',
  event:event({image:photo,imageKind:'artist-photo',imageSource:'deezer',imageCredit:credit})};
 const h=setup({saved:{'show-1':saved}});
 const live=event({image:poster,imageKind:'event-poster',imageSource:'venue'});
 h.refresh([live]);
 const next=h.saved()['show-1'];
 assert.equal(next.status,'going');
 assert.equal(next.suggestionReason,'Favourite');
 assert.equal(next.suggested,true);
 assert.equal(next.event.image,poster);
 assert.equal(next.event.imageKind,'event-poster');
 assert.equal(next.event.imageSource,'venue');
 assert.ok(!next.event.imageCredit);
 assert.equal(h.artwork(next.event).image,poster);
 assert.equal(h.writes.length,1);
 h.refresh([live]);
 assert.equal(h.writes.length,1);
});
test('refresh repairs changed credit for the same URL but never erases a saved poster when the live feed has no image',()=>{
 const h=setup({saved:{'show-1':{status:'deciding',event:event({image:poster,imageKind:'event-poster',imageCredit:oldCredit})}}});
 const corrected=event({image:poster,imageKind:'event-poster',imageCredit:{text:'New poster credit',url:'https://venue.example/new-credit'}});
 h.refresh([corrected]);
 assert.deepEqual(h.saved()['show-1'].event.imageCredit,corrected.imageCredit);
 assert.equal(h.writes.length,1);
 h.refresh([event()]);
 assert.equal(h.saved()['show-1'].event.image,poster);
 assert.equal(h.writes.length,1);
});
