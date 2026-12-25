const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const {readFileSync}=require('node:fs')

async function check(browser,folder,width){
 const stats=JSON.parse(readFileSync(join(folder,'counts.json'),'utf8'))
 const page=await browser.newPage({viewport:{width,height:840},offline:true})
 const errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 await page.goto(pathToFileURL(join(folder,'index.html')).href)
 const count=()=>page.evaluate(()=>found.length)
 const fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
 assert.equal(await count(),stats.priority)
 await fits()
 await page.click('#next')
 assert.equal(await page.evaluate(()=>page),1)
 await page.click('#prev')
 for(const [name,expected] of Object.entries({other:642,same:1258,official:2130,sample:14})){
   await page.selectOption('#group',name)
   assert.equal(await count(),expected)
   await fits()
 }
 await page.fill('#term','٨٦٧ / ٥٢')
 assert(await page.evaluate(()=>found.some(x=>x[0]===91103)))
 await page.selectOption('#group','other')
 assert(await page.evaluate(()=>found.some(x=>x[0]===22125)))
 await page.fill('#term','لا يشترط فى الدليل')
 const panel=page.locator('article').filter({hasText:'موسوعة'}).first()
 await panel.locator('details').first().locator('summary').click()
 assert((await panel.locator('mark').textContent()).includes('الدليل'))
 await fits()
 await page.fill('#term','9999999999')
 assert.equal(await count(),0)
 await page.click('button[type=reset]')
 await page.waitForFunction(()=>found.length===stats.priority)
 assert.deepEqual(errors,[])
 await page.close()
 console.log('Offline reader and evidence passed',width)
}
;(async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{for(const width of [375,1200])await check(browser,process.argv[2],width)}
 finally{await browser.close()}
})()
