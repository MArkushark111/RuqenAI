import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
const server = await preview({ preview: { port: 1439, host: '127.0.0.1' } });
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1250, height: 810 } });
  page.on('pageerror', (e) => console.log(e.message));
  page.setDefaultTimeout(4000);
  await page.addInitScript(() => {
    window.isTauri = true;
    const chats = [],
      msgs = {};
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' } },
      transformCallback() {
        return 1;
      },
      invoke: async (cmd, a) => {
        switch (cmd) {
          case 'library':
            return { chats, prefs: {} };
          case 'endpoints':return {};
          case 'models': return a.provider === 'ollama' ? ['llama3.2:latest', 'qwen2.5:3b'] : [];
          case 'configured':
            return ['deepseek', 'ollama'];
          case 'save': {
            const i = chats.findIndex((c) => c.id === a.chat.id);
            if (i >= 0) chats.splice(i, 1);
            chats.unshift(a.chat);
            if (a.messages) msgs[a.chat.id] = a.messages;
            return;
          }
          case 'history':
            return msgs[a.id];
          case 'suggest_title': return 'First request title';
          case 'chat':
            a.out.onmessage({tasks:[{title:'Verify results',status:'in_progress'}]});
            a.out.onmessage({delivery:{name:'notes.md',mime:'application/octet-stream',data:'SGk='}});
            a.out.onmessage({reasoning_content:'~~~js\nconst x = 1;\n~~~\n'+'Long text. '.repeat(500)});
            a.out.onmessage({review:{op:'list',path:'.',folder:'folder'}});
            a.out.onmessage({action:'list · Completed'});
            a.out.onmessage({content:'I found the settings file.'});
            a.out.onmessage({toolRound:true});
            a.out.onmessage({change:{path:'src/config.ts',op:'edit_file',before:'const mode = 1;\n',content:'const mode = 2;\nconst ready = true;\n'}});
            a.out.onmessage({action:'edit_file · Completed'});
            a.out.onmessage({change:{path:'src/app.ts',op:'write',content:'export const version = 1;\n'}});
            a.out.onmessage({action:'write · Completed'});
            a.out.onmessage({
              content:
                '## Project overview\n\nThe app has three main parts.\n\n- A **React** interface\n- Streaming requests in Rust\n- A local SQLite database\n\n',
            });
            a.out.onmessage({
              content:
                'Run the desktop client with:\n\n' +
                String.fromCharCode(96).repeat(3) +
                'sh\nnpm run tauri dev\n' +
                String.fromCharCode(96).repeat(3),
              tokens: 241,
            });
            return;
          case 'plugin:dialog|open':
            return 'C:\\Projects\\Example';
          case 'preferences':
            return;
          default:
            throw Error(cmd);
        }
      },
    };
  });
  await page.goto('http://127.0.0.1:1439/');
  await page.locator('textarea').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.startup').waitFor({state:'detached'});
  await page.screenshot({ path: 'home.png', type: 'png' });
  await page.keyboard.press('Control+,');
  await page.getByPlaceholder('Search providers').waitFor();
  await page.waitForTimeout(330);
  await page.screenshot({path:'settings.png'});
  assert.equal(await page.locator('.provider-scroll button').count(),89);
  await page.getByPlaceholder('Search providers').fill('gemini');
  await page.locator('.provider-scroll button').first().click();
  await page.locator('.config code').waitFor();
  await page.getByText('MCP servers',{exact:true}).first().click();
  await page.getByPlaceholder('Server name').fill('Example');
  await page.getByText('Streamable HTTP').click();
  await page.getByPlaceholder('https://example.com/mcp').waitFor();
  await page.getByText('Appearance',{exact:true}).first().click();
  const animations=page.getByRole('switch').first();
  await animations.click();
  assert.equal(await animations.getAttribute('aria-checked'),'false');
  await animations.click();
  await page.keyboard.press('Escape');
  await page.getByTitle('Hide sidebar · Ctrl+B').click();
  await page.getByTitle('Show sidebar').click();
  await page.getByText('Add folder', { exact: true }).click();
  const permissions=page.getByTitle('Project permissions');
  for(const name of ['Approve for me','Full access','Ask for approval']){
    await permissions.click();
    await page.getByRole('menuitem',{name:new RegExp(name)}).click();
    await page.locator('.access-heading').waitFor({state:'detached'});
    assert((await permissions.textContent()).includes(name));
  }
  await page.locator('textarea').fill('Can you summarize the project?');
  await page.locator('textarea').press('Enter');
  await page.getByText('Project overview').first().waitFor();
  assert.equal(await page.getByTitle('Mode',{exact:true}).innerText(),'Build');
  await page.getByTitle('First request title').first().waitFor();
  await page.locator('.process > summary').waitFor();
  assert.equal(await page.locator('.action').count(),0);
  assert.equal(await page.locator('.process .counts').textContent(),'+3−1');
  await page.locator('.process > summary').click();
  await page.locator('.change summary').first().click();
  await page.locator('.patch .hljs-keyword').first().waitFor();
  assert.equal(await page.locator('.action').count(),3);
  assert.equal(await page.locator('.diff-line.minus').count(),1);
  assert.equal(await page.locator('.diff-line.plus').count(),2);
  await page.screenshot({path:'changes.png'});
  await page.locator('.thought summary').click();
  await page.locator('.thought .hljs-keyword').first().waitFor();
  await page.locator('.visible-jump').waitFor();
  await page.locator('.process > summary').evaluate(el=>el.click());
  await page.screenshot({ path: 'reply.png', type: 'png' });
  await page.locator('.feed').evaluate(el=>{
    el.firstElementChild.style.minHeight='2100px';
    el.scrollTop=180;
  });
  await page.locator('.visible-jump').click();
  await page.waitForFunction(()=>{const el=document.querySelector('.feed');return el.scrollHeight-el.scrollTop-el.clientHeight<2});
  await page.locator('.feed').evaluate(el=>el.firstElementChild.style.minHeight='');
  await page.locator('.thread').first().click({button:'right'});
  await page.getByText('Rename', { exact: true }).click();
  await page.locator('input:visible').fill('Architecture notes');
  await page.locator('input:visible').press('Enter');
  await page.getByTitle('New general chat').click();
  await page.getByTitle('Architecture notes').click();
  await page.getByText('Project overview').first().waitFor();
  await page.getByTitle('Mode',{exact:true}).click();
  await page.getByRole('menuitem',{name:/Plan/}).click();
  await page.locator('textarea').fill('Make a plan');
  await page.locator('textarea').press('Enter');
  await page.getByText('Yes, build it').click();
  await page.locator('.feed').getByText('Implement the plan above now. Verify the result.').waitFor();
  assert.equal(await page.getByTitle('Mode',{exact:true}).innerText(),'Build');
  await page.waitForTimeout(500);
  await page.locator('.todo-bar summary').click();
  await page.locator('.todo-bar .in_progress').waitFor();
  assert.equal(await page.locator('.deliveries a').first().getAttribute('download'),'notes.md');
  await page.locator('.todo-bar summary').click();
  await page.locator('.jump-rail button').first().hover();
  await page.locator('.jump-rail button').first().click();
  await page.waitForTimeout(500);
  await page.getByTitle('Choose model').click();
  await page.getByTitle('Switch model').click();
  await page.waitForTimeout(260);
  await page.getByTitle('qwen2.5:3b',{exact:true}).waitFor();
  await page.screenshot({path:'models.png'});
  await page.getByText('DeepSeek V4 Pro', { exact: true }).click();
  assert.equal(await page.getByTitle('Switch model').getAttribute('aria-expanded'),'false');
  await page.getByRole('slider').press('End');
  await page.waitForTimeout(300);
  await page.screenshot({path:'effort.png'});
  assert.equal(await page.getByRole('slider').getAttribute('aria-valuetext'),'Max');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 760, height: 550 });
  assert(await page.evaluate(() => document.body.scrollWidth === window.innerWidth));
  await page.getByTitle('Edit message').first().click();
  assert.equal(await page.locator('textarea').inputValue(),'Can you summarize the project?');
  await page.locator('textarea').fill('Branched');
  await page.locator('textarea').press('Enter');
  await page.getByText('Project overview').first().waitFor();
  await page.getByTitle('Architecture notes').click();
  await page.locator('.feed').getByText('Can you summarize the project?',{exact:true}).waitFor();
  await page.getByTitle('New general chat').click();
  await page.waitForTimeout(450);
  assert(await page.locator('.r3').evaluate(el=>el.getAnimations().some(a=>a.playState==='running')));
  await page.screenshot({path:'compact.png'});
  await page.getByTitle('Architecture notes').dragTo(page.locator('.section-title').filter({hasText:'Chats'}).first());
  await page.locator('.rail-scroll > .thread[title="Architecture notes"]').waitFor();
  console.log('Smoke passed');
} finally {
  await browser.close();
  server.httpServer.close();
}
