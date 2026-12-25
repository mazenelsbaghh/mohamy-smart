const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ offline: true, viewport: {width: 1120, height: 760} });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(resolve(process.argv[2], 'index.html')).href);
    await page.waitForSelector('article', { timeout: 10000 });
    const count = () => page.locator('#count').innerText();
    console.log(await count());
    assert.equal(await page.locator('#edition option').count(), 1207);
    await page.click('#more');
    assert.equal(await page.locator('article').count(), 40);
    await page.selectOption('#scope', 'matched');
    const fs = require('node:fs');
    const expected = ['versions.json','expansion/labour-versions.json'].map(v=>resolve(process.argv[2],v))
      .filter(p=>fs.existsSync(p)).reduce((sum,p)=>sum+JSON.parse(fs.readFileSync(p,'utf8')).length,0);
    await page.waitForFunction(n => document.querySelector('#count').textContent.startsWith(n+' '),expected.toLocaleString('ar-EG'));
    await page.selectOption('#edition','civil');
    await page.fill('#item','٥٦٤');
    await page.waitForFunction(() => document.querySelectorAll('article').length===1);
    assert.match(await page.locator('article').innerText(), /يلتزم المؤجر/);
    assert.equal(await page.locator('article a').count(),3);
    await page.fill('#item','١٥٧');
    await page.waitForFunction(() => !document.querySelector('article'));
    await page.click('#reset');
    await page.setViewportSize({width: 375,height:740});
    await page.fill('#query','يلتزم المؤجر أن يسلم');
    await page.press('#query','Enter');
    await page.waitForFunction(() => document.querySelector('article')?.textContent.includes('المادة 564'));
    assert.match(await page.locator('article').first().innerText(), /المادة 564/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth));
    await page.click('#reset');
    await page.selectOption('#scope','archive');
    await page.waitForFunction(() => document.querySelector('article small').textContent.includes('مقطع'));
    assert.equal(await page.locator('article strong').count(),0);
    console.log(await count());
    if (fs.existsSync(resolve(process.argv[2],'expansion/index.html'))) {
      await page.click('a[href="expansion/index.html"]');
      await page.waitForSelector('article');
      await page.selectOption('#kind','تشريع');
      await page.fill('#number','١٧٤');
      await page.fill('#year','٢٠٢٥');
      await page.waitForFunction(()=>document.querySelectorAll('article').length===1);
      assert.match(await page.locator('article').innerText(),/2027-10-01/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth));
      await page.click('#reset');
      await page.selectOption('#filter','matched');
      await page.waitForFunction(()=>document.querySelector('article small')?.textContent.includes('نقض'));
      await page.click('#reset');
      await page.selectOption('#kind','مقتطفات مقابلة');
      await page.fill('#number','٢٤٤٥');
      await page.waitForFunction(()=>document.querySelectorAll('article').length===1);
      assert.match(await page.locator('article').innerText(),/إبطال بيع ملك الغير/);
      assert.match(await page.locator('article a').last().getAttribute('href'),/#page=2$/);
      console.log('publication filters, dates, excerpts and mobile passed');
    }
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
