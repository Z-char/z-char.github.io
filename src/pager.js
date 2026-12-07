// Pager effects are separate from shell effects. No command history is modified here.
const keyActions = new Map([
  ['j','down'], ['ArrowDown','down'], ['k','up'], ['ArrowUp','up'],
  [' ','nextPage'], ['PageDown','nextPage'], ['b','prevPage'], ['PageUp','prevPage'],
  ['g','start'], ['Home','start'], ['G','end'], ['End','end'],
  ['/','search'], ['n','nextMatch'], ['N','prevMatch'], ['q','close'], ['Escape','close'],
]);
export function pagerAction(key) { return keyActions.get(key); }

// Literal, case-insensitive search; offsets refer to the original UTF-16 string.
export function findMatches(text, query) {
  if (!query) return [];
  const pattern = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(text.matchAll(new RegExp(pattern,'giu')), m=>({start:m.index,end:m.index+m[0].length}));
}
export function nextMatchIndex(index, count, delta) {
  return count ? ((index+delta)%count+count)%count : -1;
}

// Index text within each block, so inline Markdown does not interrupt a match.
function textRuns(article) {
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
  const runs = [];
  const blocks = 'p,h1,h2,h3,h4,h5,h6,li,pre,td,th,blockquote,div,article';
  let node;
  while ((node=walker.nextNode())) {
    if (!node.data || !node.parentElement) continue;
    const block=node.parentElement.closest(blocks) ?? article;
    let run=runs.at(-1);
    if (!run || run.block!==block) {run={block,text:'',nodes:[]};runs.push(run);}
    const start=run.text.length;
    run.text+=node.data;
    run.nodes.push({node,start,end:run.text.length});
  }
  return runs;
}
function clearMarks(article) {
  for (const mark of article.querySelectorAll('mark.pager-match')) mark.replaceWith(...mark.childNodes);
  article.normalize();
}
function highlight(article, query) {
  clearMarks(article);
  const groups=[];
  for (const run of textRuns(article)) {
    const matches=findMatches(run.text,query);
    const marked=matches.map(()=>[]);
    let first=0;
    for (const {node,start,end} of run.nodes) {
      while(first<matches.length && matches[first].end<=start) first++;
      const fragments=document.createDocumentFragment();
      let offset=0;
      for(let i=first;i<matches.length && matches[i].start<end;i++) {
        const a=Math.max(0,matches[i].start-start), b=Math.min(end-start,matches[i].end-start);
        if(a>=b) continue;
        fragments.append(node.data.slice(offset,a));
        const mark=document.createElement('mark');mark.className='pager-match';mark.textContent=node.data.slice(a,b);
        fragments.append(mark);marked[i].push(mark);offset=b;
      }
      if(offset) {fragments.append(node.data.slice(offset));node.replaceWith(fragments);}
    }
    groups.push(...marked);
  }
  return groups;
}

export function createPager(root, {onClose=()=>{}}={}) {
  const viewport=root.querySelector('#pager-viewport');
  const article=root.querySelector('#pager-article');
  const pathLabel=root.querySelector('#pager-path');
  const position=root.querySelector('#pager-position');
  const status=root.querySelector('#pager-status');
  const form=root.querySelector('#pager-search-form');
  const input=root.querySelector('#pager-query');
  let active=false, query='', groups=[], index=-1;
  const focus=()=>viewport.focus({preventScroll:true});
  function updatePosition() {
    const max=Math.max(0,viewport.scrollHeight-viewport.clientHeight);
    position.textContent=max<=1 || viewport.scrollTop>=max-1?'(END)':`${Math.floor(100*viewport.scrollTop/max)}%`;
  }
  function closeSearch() {form.hidden=true;input.value='';focus();}
  function openSearch() {form.hidden=false;input.value=query;input.focus();input.select();}
  function selectMatch(next) {
    if(index>=0) for(const mark of groups[index]) mark.classList.remove('pager-current');
    index=next;
    if(index<0) return;
    for(const mark of groups[index]) mark.classList.add('pager-current');
    const mark=groups[index][0];
    viewport.scrollTop+=mark.getBoundingClientRect().top-viewport.getBoundingClientRect().top-viewport.clientHeight/3;
    status.textContent=`/${query} — ${index+1}/${groups.length}`;
    updatePosition();
  }
  function search(value) {
    query=value;groups=highlight(article,query);index=-1;
    if(groups.length) selectMatch(0);
    else status.textContent=query?`Pattern not found: ${query}`:'Search cleared';
  }
  function moveMatch(delta) {
    if(!query) {openSearch();return;}
    if(groups.length) selectMatch(nextMatchIndex(index,groups.length,delta));
  }
  function close() {
    if(!active) return;
    active=false;root.hidden=true;form.hidden=true;
    article.replaceChildren();input.value='';status.textContent='';pathLabel.textContent='';query='';groups=[];index=-1;
    onClose();
  }
  function open({path,html}) {
    // The HTML comes from the existing trusted Markdown rendering pipeline.
    article.innerHTML=html;pathLabel.textContent=path;
    query='';groups=[];index=-1;status.textContent='';form.hidden=true;input.value='';
    root.hidden=false;active=true;viewport.scrollTop=0;updatePosition();focus();
  }
  function perform(action) {
    const page=Math.max(40,viewport.clientHeight-40);
    switch(action) {
      case 'down': viewport.scrollTop+=40;break;
      case 'up': viewport.scrollTop-=40;break;
      case 'nextPage': viewport.scrollTop+=page;break;
      case 'prevPage': viewport.scrollTop-=page;break;
      case 'start': viewport.scrollTop=0;break;
      case 'end': viewport.scrollTop=viewport.scrollHeight;break;
      case 'search': openSearch();break;
      case 'nextMatch': moveMatch(1);break;
      case 'prevMatch': moveMatch(-1);break;
      case 'close': close();break;
    }
    if(active) updatePosition();
  }
  root.addEventListener('keydown',event=>{
    if(!active || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if(event.target===input) {
      if(event.key==='Escape') {event.preventDefault();closeSearch();}
      return;
    }
    if(event.key===' ' && event.target.closest('button,a')) return;
    const action=pagerAction(event.key);
    if(action) {event.preventDefault();perform(action);}
  });
  form.addEventListener('submit',event=>{event.preventDefault();if(!active)return;search(input.value);closeSearch();});
  for(const button of root.querySelectorAll('[data-pager-action]')) button.addEventListener('click',()=>{
    if(!active)return;
    perform(button.dataset.pagerAction);
    if(active && form.hidden) focus();
  });
  viewport.addEventListener('scroll',updatePosition,{passive:true});
  new ResizeObserver(()=>{if(active)updatePosition();}).observe(article);
  new ResizeObserver(()=>{if(active)updatePosition();}).observe(viewport);
  return Object.freeze({open,close,get active(){return active;}});
}
