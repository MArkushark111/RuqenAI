(async () => {
  const invoke = window.__TAURI_INTERNALS__.invoke;
  async function wait(check) {
    for (let i = 0; i < 120; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 60));
    }
    throw Error('Timed out ' + String(check) + ' ' + document.body.innerText.slice(-250));
  }
  try {
    const send = async (value) => {
      const input = document.querySelector('textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(() => document.querySelector('.send:enabled'));
      document.querySelector('.send').click();
    };
    await wait(() => document.querySelector('textarea'));
    await wait(() => !document.querySelector('.startup'));
    document.querySelector('.model').click();
    await wait(()=>document.querySelector('.thumb'));
    document.querySelector('.thumb').dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));
    await wait(()=>document.querySelector('.model-name strong').textContent==='Max');
    document.querySelector('.model').click();
    await send('test message');
    await wait(()=>document.querySelector('.question-card button'));
    document.querySelector('.question-card button').click();
    await wait(() => document.querySelector('.reply footer'));
    const { chats } = await invoke('library');
    const first = await invoke('history', { id: chats[0].id });
    if(first[1].tasks[0].title!=='Select color'||!first[1].actions[0].includes('Blue'))throw Error('Missing tool results');
    if (!first[0].sentAt) throw Error('Timestamp missing');
    if (first[1].text !== 'Local reply' || first[1].tokens !== 19) throw Error(JSON.stringify(first));
    await send('cancel me');
    await wait(() => document.querySelector('.reply:last-child .prose').textContent.includes('Local'));
    document.querySelector('[title="Stop"]').click();
    await wait(() => document.body.innerText.includes('Stopped'));
    await invoke('report', { result: 'OK' });
  } catch (e) {
    await invoke('report', { result: String(e) });
  }
})();
