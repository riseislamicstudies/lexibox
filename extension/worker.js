chrome.runtime.onInstalled.addListener(()=>chrome.contextMenus.create({id:'save',title:'LexiBox · %s',contexts:['selection']}));
chrome.action.onClicked.addListener(()=>chrome.runtime.openOptionsPage());
chrome.contextMenus.onClicked.addListener(async(info,tab)=>{
 if(info.menuItemId!=='save')return;
 const word=(info.selectionText||'').trim().slice(0,120);if(!word)return;
 let sentence='';try{const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id,frameIds:[info.frameId||0]},func:()=>{
 const sel=getSelection();if(!sel.rangeCount)return '';const r=sel.getRangeAt(0),node=r.startContainer;if(node.nodeType!==3||node!==r.endContainer)return '';const s=node.nodeValue;return (s.slice(Math.max(0,r.startOffset-260),r.startOffset).split(/[.?!؟\n]/).pop()+sel.toString()+s.slice(r.endOffset,r.endOffset+260).split(/[.?!؟\n]/)[0]).trim()}});sentence=result.result||''}catch{}
 let source='';try{const u=new URL(info.pageUrl);if(/^https?:$/.test(u.protocol))source=u.origin+u.pathname}catch{}
 const key=crypto.randomUUID();await chrome.storage.session.set({[key]:{word,sentence,source}});await chrome.tabs.create({url:chrome.runtime.getURL('options.html#'+key)})
});
