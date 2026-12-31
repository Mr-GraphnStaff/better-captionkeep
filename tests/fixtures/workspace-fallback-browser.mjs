import {writeFile} from 'node:fs/promises';

const sourceUrl = 'https://teams.microsoft.com/l/meetup-join/synthetic';

// Render the actual workspace after opening it through the real compatibility
// helper. Browser/provider APIs are deterministic synthetic fixtures here.
export async function verifyWorkspaceFallback(cdp, {screenshot} = {}) {
  const evaluate = async expression => {
    const result = await cdp.send('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true});
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  };
  const waitFor = async expression => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate(expression)) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(`Workspace fallback did not reach its expected rendered state: ${expression}`);
  };
  const opened = await evaluate(`(async () => {
    chrome.tabs.query=async()=>[{id:7,url:${JSON.stringify(sourceUrl)},windowId:11}];
    chrome.sidePanel={setOptions:async()=>{},open:async()=>{throw Error('Synthetic panel refusal');}};
    let created;
    chrome.tabs.create=async options=>{created=options.url;return {id:99,windowId:11};};
    const surface=await CaptionKeepBrowserCompat.openWorkspace();
    return {surface,url:created};
  })()`);
  if (opened?.surface !== 'tab' || !opened.url) throw new Error('Panel refusal did not create a workspace tab');
  const source = `(() => {
    const state=globalThis.__fallbackFixture={sourceOpen:true,requests:[],removed:[],panelCloses:0,updates:[]};
    state.generation=Number(sessionStorage.getItem('__qaFallbackNavigation')||0)+1;
    sessionStorage.setItem('__qaFallbackNavigation',String(state.generation));
    const context={sessionId:'synthetic-origin',meetingTitle:'Synthetic originating meeting',providerLabel:'Microsoft Teams',
      isInMeeting:true,capturing:true,captureState:'capturing',
      transcriptArray:[{key:'origin-1',Name:'Synthetic speaker',Text:'Origin caption only',Time:'10:00',capturedAt:'2026-12-31T10:00:00Z'}]};
    Object.assign(chrome.tabs,{
      query:async()=>[{id:99,url:location.href,windowId:11}],
      get:async id=>{if(id!==7||!state.sourceOpen)throw Error('Synthetic originating tab closed');return {id:7,url:${JSON.stringify(sourceUrl)},windowId:11};},
      getCurrent:async()=>({id:99,url:location.href,windowId:11}),
      sendMessage:async(id,message)=>{state.requests.push({id,message:message.message});if(id!==7)throw Error('Wrong source tab');return structuredClone(context);},
      remove:async id=>{state.removed.push(...[].concat(id));},
      update:async(id,options)=>{state.updates.push({id,options});throw Error('Meeting navigation is forbidden in this fixture');}
    });
    chrome.sidePanel={close:async()=>{state.panelCloses++;},setOptions:async()=>{state.panelCloses++;},open:async()=>{throw Error('Synthetic refusal');}};
    chrome.runtime.sendMessage=async message=>({ok:true,markers:[],artifacts:message.artifact?[message.artifact]:[]});
  })();`;
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {source});
  const navigate = async () => {
    const previous=await evaluate(`globalThis.__fallbackFixture?.generation||0`);
    await cdp.send('Page.navigate', {url:opened.url});
    await waitFor(`globalThis.__fallbackFixture?.generation>${previous} && document.readyState==='complete' && document.getElementById('meeting-title')?.textContent==='Synthetic originating meeting' && document.getElementById('transcript-list')?.textContent.includes('Origin caption only')`);
    await evaluate(`document.getElementById('transcript-tab').click()`);
  };
  await navigate();
  const checks = [{name:'Panel refusal opens a tab through the actual workspace helper',passed:true}];
  const visible = await evaluate(`(() => {
    const caption=document.querySelector('.caption-text');
    const rect=caption?.getBoundingClientRect();
    return !!rect && rect.height>0 && __fallbackFixture.requests.length>0 && __fallbackFixture.requests.every(request=>request.id===7);
  })()`);
  checks.push({name:'Tab-hosted workspace renders its originating meeting while the workspace is active',passed:visible});
  if (screenshot) {
    const capture = await cdp.send('Page.captureScreenshot', {format:'png'});
    await writeFile(screenshot, Buffer.from(capture.data,'base64'));
  }
  await evaluate(`document.getElementById('close-panel').click()`);
  await waitFor(`__fallbackFixture.removed.length>0`);
  const closed = await evaluate(`JSON.stringify(__fallbackFixture.removed)==='[99]' && __fallbackFixture.panelCloses===0 && __fallbackFixture.updates.length===0 && __fallbackFixture.sourceOpen`);
  checks.push({name:'Workspace Close removes only its own tab and leaves the source and real panel alone',passed:closed});
  await navigate();
  await evaluate(`__fallbackFixture.sourceOpen=false`);
  await waitFor(`document.getElementById('meeting-title')?.textContent!=='Synthetic originating meeting' && !document.getElementById('transcript-list')?.textContent.includes('Origin caption only')`);
  const cleared = await evaluate(`__fallbackFixture.requests.every(request=>request.id===7) && __fallbackFixture.removed.length===0 && __fallbackFixture.panelCloses===0 && document.getElementById('board-status').textContent.length>0`);
  checks.push({name:'Closed originating source clears the live view without following another tab',passed:cleared});
  return {checks};
}
