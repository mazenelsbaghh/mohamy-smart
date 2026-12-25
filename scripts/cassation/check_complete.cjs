const {chromium}=require('playwright')
const {join}=require('node:path')
const {readFileSync}=require('node:fs')
const {pathToFileURL}=require('node:url')
const assert=require('node:assert/strict')
const folder=process.argv[2]
const stats=JSON.parse(readFileSync(join(folder,'counts.json')))
async function check(browser,width){
 const p=await browser.newPage({viewport:{width,height:860},offline:true})
 const errors=[]
 p.on('pageerror',err=>errors.push(err.message))
 await p.goto(pathToFileURL(join(folder,'index.html')).href)
 const count=()=>p.locator('article').count()
 const fits=async()=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width)
 assert.equal(await p.evaluate(()=>rows.length),stats.pdfEntries)
 await fits()
 await p.fill('#term','٤٣٩٤ / ٨٧')
 assert.equal(await count(),1)
 assert.equal(await p.locator('article .file').getAttribute('href'),'pdf/37783.pdf')
 await p.locator('article summary').click()
 await fits()
 await p.selectOption('#branch','جنائي')
 assert.equal(await count(),0)
 await p.fill('#term','30411')
 assert.equal(await count(),1)
 await p.locator('[type=reset]').click()
 await p.waitForFunction(()=>document.querySelectorAll('article').length===Math.min(rows.length,15))
 await p.selectOption('#method','مراجعة بصرية لكل الصفحات')
 assert.equal(await count(),Math.min(stats.visual,15))
 await p.selectOption('#method','')
 if(stats.pdfEntries>15) {
   await p.click('#next')
   assert.equal(await p.evaluate(()=>offset),15)
   await p.click('#prev')
 }
 await fits()
 assert.deepEqual(errors,[])
 await p.close()
 console.log('Offline reader OK',width)
}
;(async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{for(const width of [375,1200]) await check(browser,width)}
 finally{await browser.close()}
})()
