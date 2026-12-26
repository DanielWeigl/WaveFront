const {chromium}=require('playwright');const fs=require('fs');
const out=process.argv[2];
(async()=>{const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const go=async(o)=>{const p=await b.newPage(o);p.on('console',m=>m.type()=='error'&&console.log('ERR',m.text()));p.on('pageerror',e=>console.log('PE',e.message));await p.goto('file://'+process.cwd()+'/dist/index.html');await done(p);return p};
const pick=async(p,v)=>{await p.click('#example');await p.click(`#picker [data-v="${v}"]`)};
const done=async p=>{await p.waitForFunction(()=>document.querySelector('#info')?.style.opacity=='1'&&document.querySelectorAll('#info dd')[2]?.textContent,null,{timeout:20000});await p.waitForTimeout(700)};
const p=await go({viewport:{width:1360,height:820}});await p.screenshot({path:out+'/0.png'});await p.click('#bar button:nth-child(2)');await p.waitForTimeout(300);await p.screenshot({path:out+'/top.png'});
for(const i of ['leaning-waves','perforated-plate','curved-slats']){await pick(p,'e:'+i);await p.waitForTimeout(300);await done(p);await p.screenshot({path:out+`/${i}.png`})}
// User interface
await pick(p,'neu');await p.waitForTimeout(300);
await p.click('#add-prim');await p.screenshot({path:out+'/menu.png'});
await p.click('.menu button:first-child');
const ta=p.locator('textarea');await ta.fill('12 + force*sin(x/width');console.log('incomplete:',await p.textContent('.err'));
await ta.fill('12 + force*sin(x/width)');console.log('sliders:',await p.locator('.param .nm').allTextContents());
await p.locator('.param input[type=range]').first().fill('6');await p.waitForTimeout(600);await done(p);
await p.click('#add-prim');await p.click('.menu button:nth-child(3)');await p.click('#add-op');await p.click('.menu button:first-child');await p.waitForTimeout(600);await done(p);
console.log('cards:',await p.locator('.ttl').allInnerTexts(),await p.locator('#info').innerText());await p.screenshot({path:out+'/bool.png'});
const [d]=await Promise.all([p.waitForEvent('download'),p.click('#stl')]);const f=await d.path();const s=fs.readFileSync(f);console.log(d.suggestedFilename(),s.length,84+50*s.readUInt32LE(80));
await p.click('#undo');await p.waitForTimeout(500);console.log('after undo',await p.locator('.item').count());await p.click('#redo');await p.waitForTimeout(700);
const n=await p.locator('.item').count();await p.reload();await done(p);console.log('after reload',await p.locator('.item').count(),n);
const q=await go({viewport:{width:400,height:800},colorScheme:'dark'});await q.click('[data-tab=right]');await q.waitForTimeout(500);await q.screenshot({path:out+'/m.png'});
await b.close()})().catch(e=>{console.log(e);process.exit(1)})
