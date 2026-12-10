import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium,webkit}=require(process.env.SSN_PLAYWRIGHT_MODULE||'playwright');
const root=process.cwd(),dir=path.join(root,'.allstar-mobile-preview');
let server;
await fs.mkdir(dir,{recursive:true});
try{
 await fs.writeFile(path.join(dir,'index.html'),'<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/.allstar-mobile-preview/entry.jsx"></script></body></html>');
 await fs.writeFile(path.join(dir,'entry.jsx'),`
import React from 'react';
import {createRoot} from 'react-dom/client';
import AllstarNomineeRace from '../src/AllstarNomineeRace.jsx';
import pool from '../src/players.json';
import '../src/season.css';
import '../src/styles.css';
import '../src/mobile.css';
const mode=new URLSearchParams(location.search).get('mode');
const now=Date.now();
const nominees=['supa','galaxy'].flatMap(conference=>['agp','ogp','dgp','pgp'].flatMap(category=>pool.slice(0,5).map((p,i)=>({player:p.id,rank:i+1,teamName:'Yoshi’s Island Extraordinary Eggsplorers',gamesPlayed:9,average:123.45-i,category,conference}))));
let choices={supa:[],galaxy:[]},pitcherChoices={supa:[],galaxy:[]};
const results=Object.fromEntries(['supa','galaxy'].map(c=>[c,pool.slice(0,5).map((p,i)=>({player:p.id,rank:i+1,votes:10-i,elected:true,cutoffTie:false}))]));
const supabase={rpc:async(name,args)=>{
 if(name==='ssl_allstar_set_votes'){const {target_conference:c,target_player:p,vote_count:n}=args;choices={...choices,[c]:[...choices[c].filter(x=>x!==p),...Array(n).fill(p)]};return {data:choices[c]}}
 if(name==='ssl_allstar_set_pitcher_votes'){const {target_conference:c,target_player:p,vote_count:n}=args;pitcherChoices={...pitcherChoices,[c]:[...pitcherChoices[c].filter(x=>x!==p),...Array(n).fill(p)]};return {data:pitcherChoices[c]}}
 return {data:{serverNow:new Date(now).toISOString(),openedAt:mode==='race'?null:new Date(now-1000).toISOString(),closesAt:mode==='race'?null:new Date(now+(mode==='closed'?-500:172799000)).toISOString(),released:mode==='race'?3:6,scheduled:6,nominees,myChoices:choices,myPitcherChoices:pitcherChoices,totals:{},results:mode==='closed'?results:{},runoffs:{}}};
}};
const league={season:{id:'sample',teams:[],games:[]},access:{signedIn:true,role:'gm'},supabase};
createRoot(document.getElementById('root')).render(<main className="container page-content"><AllstarNomineeRace league={league}/></main>);
`);
 server=await createServer({configFile:false,root,base:'/',server:{host:'127.0.0.1',port:4198,strictPort:true}});
 await server.listen();
 for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]){
  const browser=await engine.launch({headless:true});
  try{
   const page=await browser.newPage({viewport:{width:390,height:844}});
   await page.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:4198/')?r.continue():r.abort());
   for(const width of [320,375,390,430,768,1280]){
    await page.setViewportSize({width,height:844});
    for(const mode of ['race','open','closed']){
     await page.goto('http://127.0.0.1:4198/.allstar-mobile-preview/?mode='+mode);
     await page.locator(mode==='closed'?'.ssl-allstar-final-table tbody tr':'.ssl-allstar-table tbody tr').first().waitFor();
     if(mode==='open')await page.getByRole('button',{name:/Add general vote to/}).first().waitFor();
     if(mode==='closed')await page.getByRole('heading',{name:'All-Star Voting Results'}).waitFor();
     const geometry=await page.evaluate(()=>{
      const panel=document.querySelector('.ssl-allstar-race'),row=panel.querySelector('tbody tr'),bounds=panel.getBoundingClientRect();
      const cells=[...row.cells].map(e=>e.getBoundingClientRect());
      const overflow=[...panel.querySelectorAll('.ssl-allstar-conferences button,.ssl-allstar-categories button,tbody td,.ssl-allstar-vote-stepper')].some(e=>{const r=e.getBoundingClientRect();return r.left<bounds.left-1||r.right>bounds.right+1||e.scrollWidth>e.clientWidth+2;});
      const overlap=cells.some((a,i)=>cells.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1));
      return {overflow,overlap,pageWidth:document.documentElement.scrollWidth,viewport:innerWidth};
     });
     assert(!geometry.overflow&&!geometry.overlap&&geometry.pageWidth<=geometry.viewport+1,name+' '+width+' '+mode+' '+JSON.stringify(geometry));
     if(mode==='open'){
      const add=page.getByRole('button',{name:/Add general vote to/}).first(),remove=page.getByRole('button',{name:/Remove general vote from/}).first();
      const b=await add.boundingBox();assert(b.width>=44&&b.height>=44);
      await add.click();await add.click();assert(await add.isDisabled());
      await page.getByRole('tab',{name:'Top 15 OGP'}).click();assert(await add.isDisabled());
      await remove.click();assert(await add.isEnabled());
      await page.getByRole('tab',{name:'Top 10 PGP'}).click();
      const pitcher=page.getByRole('button',{name:/Add Pitcher Vote to/}).first();await pitcher.click();assert(await add.isDisabled());assert(await pitcher.isDisabled());
     }
    }
   }
  }finally{await browser.close()}
 }
 console.log('All-Star mobile layouts pass 320–1280px in Chromium and WebKit, race/open/closed, two-vote controls and category switching.');
}finally{if(server)await server.close();await fs.rm(dir,{recursive:true,force:true})}
