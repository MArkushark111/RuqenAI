// Launch a hidden build in an isolated directory. No API key, personal database or external provider.
import fs from 'node:fs';
import { resolve, join } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
const target = resolve('src-tauri/target');
const dir = join(target, 'native-smoke');
fs.mkdirSync(dir, { recursive: true });
for (const file of ['Cargo.toml', 'Cargo.lock', 'src', 'build.rs', 'icons', 'capabilities'])
  fs.cpSync('src-tauri/' + file, join(dir, file), { recursive: true });
fs.copyFileSync('src/providers.json',join(dir,'providers.json'));
fs.cpSync('dist', join(dir, 'dist'), { recursive: true });
const config = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json'));
config.build.frontendDist = 'dist';
config.identifier = 'ai.ruqen.smoketest';
config.app.windows[0].visible = false;
fs.writeFileSync(join(dir, 'tauri.conf.json'), JSON.stringify(config));
const patch = (file, find, replacement) => {
  const path = join(dir, file);
  const content = fs.readFileSync(path, 'utf8');
  assert(content.includes(find), find);
  fs.writeFileSync(path, content.replace(find, replacement));
};
patch('src/main.rs','../../src/providers.json','../providers.json');
patch('Cargo.toml', 'name = "ruqenai-desktop"', 'name = "ruqenai-smoke"');
patch('src/store.rs', 'Connection::open(dir.join("studio.sqlite3"))', 'Connection::open_in_memory()');
patch(
  'src/main.rs',
  'let req = client.request(method, format!("{}/{}", endpoint(provider)?, route));',
  'return Ok(client.request(method, std::env::var("TEST_URL").unwrap())); let req=client.request(method,"");',
);
patch(
  'src/main.rs',
  'fn configured(app: AppHandle) -> Vec<String> {',
  'fn configured(app: AppHandle) -> Vec<String> { return vec!["deepseek".into()];',
);
patch(
  'src/main.rs',
  'fn main() {',
  '#[tauri::command]\nfn report(app: AppHandle, result: String){std::fs::write("result.txt",result).unwrap();app.exit(0)}\nfn main(){',
);
patch('src/main.rs', 'store::library,', 'report,store::library,');
patch(
  'src/main.rs',
  '.manage(Runs::default())',
  '.manage(Runs::default()).on_page_load(|w,_| {w.eval(include_str!("../verify.js")).unwrap();})',
);

fs.copyFileSync('tests/verify.js', join(dir, 'verify.js'));
execFileSync(
  'cargo',
  ['build', '--release', '--offline', '--features', 'tauri/custom-protocol', '--target-dir', target],
  { cwd: dir, stdio: 'inherit' },
);
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const payload = JSON.parse(body);
    if(payload.stream===false){res.end(JSON.stringify({choices:[{message:{content:'Local test title'}}]}));return}
    assert.equal(payload.thinking.type, 'enabled');
    assert.equal(payload.reasoning_effort, 'max');
    const last=payload.messages.at(-1);
    let text=last.content;
    if(last.role==='tool'){
      assert.equal(JSON.parse(text).answer,'Blue');
      text='test message';
    } else if(text==='test message'){
      assert(payload.tools.some(t=>t.function.name==='ask_question'));
      const calls=[['update_plan',{tasks:[{title:'Select color',status:'in_progress'}]}],['ask_question',{question:'Which color?',choices:['Blue','Green']}]].map(([name,args],index)=>({index,id:'call'+index,type:'function',function:{name,arguments:JSON.stringify(args)}}));
      res.writeHead(200,{'Content-Type':'text/event-stream'});
      res.end('data: '+JSON.stringify({choices:[{delta:{tool_calls:calls},finish_reason:'tool_calls'}]})+'\n\ndata: [DONE]\n\n');
      return;
    }
    assert(['test message', 'cancel me'].includes(text));
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: {"choices":[{"delta":{"content":"Local "}}]}\r\n\r\n');
    if (text === 'test message')
      setTimeout(
        () =>
          res.end(
            'data: {"choices":[{"delta":{"content":"reply"}}],"usage":{"total_tokens":19}}\n\ndata: [DONE]\n\n',
          ),
        300,
      );
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
fs.writeFileSync(join(dir, 'result.txt'), 'No test result');
const proc = spawn(join(target, 'release', 'ruqenai-smoke.exe'), [], {
  cwd: dir,
  windowsHide: true,
  env: { ...process.env, TEST_URL: 'http://127.0.0.1:' + server.address().port },
});
const timeout = setTimeout(() => proc.kill(), 25000);
await new Promise((r) => proc.on('exit', r));
clearTimeout(timeout);
server.close();
assert.equal(fs.readFileSync(join(dir, 'result.txt'), 'utf8'), 'OK');
console.log('Native WebView, SQL, stream and cancellation passed.');
