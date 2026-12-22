// PROTOTYPE. The typed-input lesson in real Linux, on a runtime folder that has
// the console commands of runtime-linux's design/typed-input branch.
// Usage: node tests/typed-input-real.cjs ROOT VERSION [gcc|tinycc] [320|390|820] [SCREENSHOT_DIR]
//   ROOT holds runtime-linux/VERSION/. ALL=1 tries every wrong attempt and fix.
const assert=require('assert/strict'),fs=require('fs');const {chromium}=require('playwright');// The course branch and a runtime folder on one origin, as GitHub Pages has them.
const http=require('http'),path=require('path');
const T={'.html':'text/html; charset=utf-8','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.txt':'text/plain'};
const serve=(root,ver,{site=path.join(__dirname,'../site'),delay=0}={})=>new Promise(ok=>{const state={runtimeOnline:true};
 const s=http.createServer((q,r)=>{let p=decodeURIComponent(new URL(q.url,'http://x').pathname);const J=o=>r.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(o));
  if(p.startsWith('/runtime-linux/')&&!state.runtimeOnline)return q.socket.destroy();
  if(p==='/c-foundry/runtime.json')return J({runtimes:[{repository:'snowch-labs/runtime-linux',tag:'runtime-linux-'+ver,commit:'0'.repeat(40),inventory_sha256:'0'.repeat(64),runtime_url:`http://127.0.0.1:${s.address().port}/runtime-linux/${ver}/`}]});
  if(p==='/runtime-linux/status.json')return J({versions:{[ver]:{state:'hosted'}}});
  let f=p.startsWith('/c-foundry/')?path.join(site,p.slice(11)):path.join(root,p);if(p.endsWith('/'))f=path.join(f,'index.html');
  if(!fs.existsSync(f)||fs.statSync(f).isDirectory())return r.writeHead(404).end();
  const b=fs.readFileSync(f);r.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream','content-length':b.length,'cache-control':p.startsWith('/runtime-linux/')?'max-age=600':'no-cache'}).end(b)});
 s.listen(0,'127.0.0.1',()=>ok({server:s,state,origin:'http://127.0.0.1:'+s.address().port}))});

const [ROOT,VERSION,comp='tinycc',width='390',shots]=process.argv.slice(2);const W=+width,H={320:640,390:844,430:932,820:1180}[W];
const OUT=(shots||'.')+'/';const L='#lesson-1 ';
(async()=>{
 const {server,origin}=await serve(ROOT,VERSION);
 const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:W,height:H},deviceScaleFactor:2,isMobile:true,hasTouch:true});const page=await ctx.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});page.on('dialog',d=>d.accept());
 await page.addInitScript(c=>{localStorage.setItem('c-foundry:code-runner-intro:1','1');if(c==='tinycc')localStorage.setItem('c-foundry:compiler','tinycc')},comp);
 await page.goto(origin+'/c-foundry/chapters/typed-input/lesson-1/');
 await page.waitForFunction(()=>document.querySelector('[data-build]').getAttribute('aria-disabled')==='false');
 const status=()=>page.textContent(L+'[data-status]'),out=()=>page.textContent(L+'[data-output]');
 const until=async(re,name)=>{const t=Date.now();await page.waitForFunction(([s,re])=>new RegExp(re).test(document.querySelector(s).textContent),[L+'[data-status]',re.source],{timeout:240000,polling:20});console.log(`${comp} ${W} ${name}: ${Date.now()-t} ms  | ${await status()}`)};
 const shot=async(name,sel)=>{if(!shots)return;await page.screenshot({path:`${OUT}${name}-${W}.png`});if(sel)await page.locator(sel).screenshot({path:`${OUT}${name}-part-${W}.png`})};
 const overflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'no sideways scroll');
 const F=L+'.program-row input';const enter=async(t,tap)=>{await page.fill(F,t);tap?await page.tap(L+'.program-enter'):await page.press(F,'Enter')};
 const focused=()=>page.evaluate(()=>document.activeElement.matches('.program-row input'));
 const sizes=async sel=>page.$$eval(sel,n=>n.filter(x=>x.offsetParent).map(x=>[x.textContent.trim().slice(0,20)||x.tagName,Math.round(x.getBoundingClientRect().height)]));
 await page.check(L+'input[value=A]');
 await page.tap(L+'[data-build]');await until(/waiting for you/,'first build to first question');
 assert.equal(await out(),'Number from 1 to 10: ');assert.ok(await focused(),'the field has the focus');
 assert.equal(await page.getAttribute(F,'inputmode'),'numeric');await overflow();
 assert.equal(await page.evaluate(()=>{const b=document.querySelector('.program-input').getBoundingClientRect(),c=document.querySelector('.program-enter').getBoundingClientRect(),o=document.querySelector('[data-output]').getBoundingClientRect();return c.right<b.right&&o.height>=120&&b.top-o.bottom>=12&&Boolean(document.querySelector('.controls [data-stop]').offsetParent)}),true,'room for the output, clear space under it, and Stop with the program controls');
 await page.waitForTimeout(300);await shot('1-question');
 // The room that a phone's keyboard leaves: about 45% of the screen.
 const room=async name=>{await page.setViewportSize({width:W,height:Math.round(H*.45)});await page.waitForTimeout(200);
   const v=await page.evaluate(()=>{const o=document.querySelector('[data-output]').getBoundingClientRect(),e=document.querySelector('.program-enter').getBoundingClientRect();return {question:o.bottom-40,enter:e.bottom,height:innerHeight}});
   assert.ok(v.question>=0&&v.enter<=v.height,'the question and Enter stay in view: '+JSON.stringify(v));await shot(name)};
 await room('1b-question-in-keyboard-room');await page.setViewportSize({width:W,height:H});
 let before;const turn=async(t,want,tap)=>{before=await out();const s=Date.now();await enter(t,tap);assert.equal(await out(),before+t+'\n','the typed line shows at once');
   await page.waitForFunction(([s,w])=>document.querySelector(s).textContent===w,[L+'[data-output]',before+t+'\n'+want],{timeout:20000,polling:10});return Date.now()-s};
 const ms=[];ms.push(await turn('11','1 to 10, please: '));assert.ok(await focused());
 await page.waitForFunction(s=>/1 to 10, please/.test(document.querySelector(s).textContent),L+'[data-status]');
 assert.equal(await page.getAttribute(F,'inputmode'),'numeric');await page.tap(L+'[data-keys]');assert.equal(await page.getAttribute(F,'inputmode'),'text');assert.ok(await focused(),'changing keys keeps the focus');
 ms.push(await turn('abc','1 to 10, please: ',true));assert.ok(await focused(),'tapping Enter keeps the focus');
 await page.waitForFunction(s=>/waiting for you/.test(document.querySelector(s).textContent),L+'[data-status]');
 await enter('');await until(/still waiting/,'an empty line');
 await page.waitForTimeout(12000);assert.match(await status(),/still waiting/,'12 s of waiting is not a time-out');
 console.log('targets',JSON.stringify(await sizes('.program-input input,.program-input button')));
 await room('2-asked-again-in-keyboard-room');await page.setViewportSize({width:W,height:H});await shot('2-asked-again');
 ms.push(await turn('7','You chose 7.\n'));console.log('turn ms',ms.join(' '));
 await until(/The program ended/,'end');assert.equal(await page.isVisible('.program-input'),false);
 assert.match(await page.textContent(L+'[data-predict-feedback]'),/You chose A/);assert.ok(await page.isVisible(L+'[data-fix]'));
 await shot('3-ended');
 // a line entered early waits for its question
 await page.tap(L+'[data-run]');await until(/waiting for you/,'run again');
 await page.evaluate(s=>{const i=document.querySelector(s),f=i.form;for(const v of['20','x','3']){i.value=v;f.requestSubmit()}},F);
 await until(/The program ended/,'three lines typed ahead');
 assert.equal(await out(),'Number from 1 to 10: 20\n1 to 10, please: x\n1 to 10, please: 3\nYou chose 3.\n');
 // stop while waiting
 await page.tap(L+'[data-run]');await until(/waiting for you/,'run again');await page.tap(L+'[data-stop]');await until(/You stopped the program/,'stop while waiting');
 // fix
 await page.tap(L+'[data-fix-load]');assert.ok(await page.isVisible(L+'[data-check]'));
 await page.tap(L+'[data-build]');await until(/waiting for you/,'build the faulty program');await enter('two');await until(/kept printing/,'a word floods, and is stopped');
 assert.match(await out(),/more characters/);await overflow();await shot('4-flood');
 const code=L+'[data-code]',faulty=await page.inputValue(code);
 const check=async(name,src,pass,want)=>{await page.fill(code,src);const s=Date.now();await page.tap(L+'[data-check]');
   await page.waitForFunction(s=>!document.querySelector(s).hidden,L+'[data-fix-feedback]',{timeout:240000,polling:20});
   const t=(await page.innerText(L+'[data-fix-feedback]')).replace(/\s+/g,' ');console.log(`${comp} check "${name}": ${Date.now()-s} ms | ${await status()} | ${t.slice(0,240)}`);
   assert.equal(t.startsWith('Fixed.'),pass,name);if(want)assert.match(t,want,name);await overflow()};
 const loop='        printf("1 to 4, please: ");\n';const at=(x)=>{assert.ok(faulty.includes(loop));return faulty.replace(loop,x+loop)};
 await check('faulty as loaded',faulty,false,/After the check typed “two”, your program kept printing and never stopped/);await shot('5-check-failed',L+'[data-fix-feedback]');
 if(shots||process.env.ALL){
 await check('one getchar',at('        getchar();\n'),false);
 await check('accepts 5',at("        while (getchar() != '\\n') {\n        }\n").replace('> 4','> 5'),false,/typed “5”, your program ended/);
 await check('refuses 4',at("        while (getchar() != '\\n') {\n        }\n").replace('> 4','> 3'),false);
 await check('gives up',at('        break;\n'),false);
 await check('fflush(stdin)',at('        fflush(stdin);\n'),false);
 await check('loop',at('        while (1) { }\n'),false,/a loop that never ends inside.*ran on without ending/);
 await check('four getchars',at('        getchar(); getchar();\n        getchar(); getchar();\n'),false,/waited without asking again/);
 await check('one word thrown away',at('        scanf("%*s");\n'),false,/waited without asking again.*typed “0”/);
 await check('question reworded',at("        while (getchar() != '\\n') {\n        }\n").replace('1 to 4, please','Again'),false,/must stay as it was.*did not print what it should/);
 await check('fix fgets in the loop',at('        char rest[100];\n        fgets(rest, 100, stdin);\n'),true);
 await check('build error',at('        getchar()\n'),false);
 await check('crash',at('        *(volatile int *)0 = 1;\n'),false);
 await check('fix fgets',`#include <stdio.h>

int main(void) {
    char line[100];
    int tickets = 0;
    printf("Tickets, 1 to 4: ");
    while (fgets(line, sizeof line, stdin) != NULL) {
        if (sscanf(line, "%d", &tickets) == 1 && tickets >= 1 && tickets <= 4) {
            break;
        }
        printf("1 to 4, please: ");
    }
    printf("Tickets: %d\\n", tickets);
    return 0;
}
`,true);
 await check('fix scanf set',at('        scanf("%*[^\\n]");\n'),true);
 await check('fix after the question',faulty.replace(loop,loop+"        while (getchar() != '\\n') {\n        }\n"),true);
 await check('fix with EOF',at("        int c;\n        while ((c = getchar()) != '\\n' && c != EOF) { }\n"),true);
 }
 await check('fix',at("        while (getchar() != '\\n') {\n        }\n"),true);
 assert.ok(await page.isVisible(L+'[data-donebar]'));await shot('6-fixed',L+'[data-fix-feedback]');
 // stop a silent loop without stopping Linux
 await page.fill(code,at('        while (1) { }\n'));await page.tap(L+'[data-build]');await until(/waiting for you/,'loop build');await enter('9');await page.waitForTimeout(900);
 const s=Date.now();await page.tap(L+'[data-stop]');await until(/You stopped/,'stop a loop');console.log('stop ms',Date.now()-s);
 await page.tap(L+'[data-run]');await until(/waiting for you/,'Linux still has the program');await enter('9');await until(/It ran for 10 seconds/,'time limit');
 // leave while it waits, and come back
 await page.reload();await page.waitForTimeout(500);console.log('after reload:',await status(),'|',JSON.stringify(await out()).slice(0,120));
 console.log('errors',errors);assert.deepEqual(errors,[]);console.log('PASS',comp,W);
 await b.close();server.close();
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
