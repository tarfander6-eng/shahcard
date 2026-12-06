const fs = require("fs");
const file = "app-v83-19.html";
const html = fs.readFileSync(file, "utf8");
const start = html.indexOf('<script id="game-poem-rotation">');
if (start < 0) throw new Error("game-poem-rotation script not found");
const close = html.indexOf("</script>", start);
if (close < 0) throw new Error("closing script tag not found");
const end = close + "</script>".length;
const old = html.slice(start, end);
const a = old.indexOf("  var poems = [");
const b = old.indexOf("  ];", a);
if (a < 0 || b < 0) throw new Error("existing fallback poem array not found");
const fallback = old.slice(a, b + 4);
const loader = String.raw\`
  var CACHE_KEY = "shahcard_ganjoor_classics_1000_v1";
  var CDN = "https://cdn.jsdelivr.net/gh/ganjoor/ganjoor-data@main/";
  var RAW = "https://raw.githubusercontent.com/ganjoor/ganjoor-data/main/";
  var groups = [
    {author:"حافظ",path:"hafez/ghazal",limit:100},
    {author:"سعدی",path:"saadi/divan/ghazals",limit:100},
    {author:"مولانا",path:"moulavi/shams/ghazalsh",limit:100},
    {author:"وحشی بافقی",path:"vahshi/divanv/ghazalv",limit:100},
    {author:"بیدل دهلوی",path:"bidel/ghazalbi",limit:100},
    {author:"شهریار",path:"shahriar/gozidegh",limit:100},
    {author:"خیام",path:"khayyam/robaee",limit:178},
    {author:"عطار",path:"attar/divana/ghazal-attar",limit:100},
    {author:"فردوسی",path:"ferdousi/shahname",limit:180,children:true}
  ];
  function shuffle(a) {
    for (var i=a.length-1;i>0;i--) {
      var j=Math.floor(Math.random()*(i+1)), t=a[i]; a[i]=a[j]; a[j]=t;
    }
    return a;
  }
  async function getJson(relative) {
    var urls=[CDN+relative,RAW+relative], lastError=null;
    for(var i=0;i<urls.length;i++){
      try {
        var response=await fetch(urls[i],{mode:"cors",cache:"force-cache"});
        if(!response.ok) throw new Error("HTTP "+response.status);
        return await response.json();
      } catch(e){lastError=e;}
    }
    throw lastError||new Error("Ganjoor fetch failed");
  }
  function poemPath(fullUrl) {
    return "poets/"+String(fullUrl||"").split("/").filter(Boolean).join("/")+".json";
  }
  function coupletsFrom(data, author) {
    var byIndex=Object.create(null), result=[];
    (data.Verses||[]).forEach(function(v){
      if(!v || !Number.isFinite(Number(v.CoupletIndex))) return;
      var k=String(v.CoupletIndex);
      if(!byIndex[k]) byIndex[k]={};
      var text=String(v.Text||"").trim();
      if(v.Position==="Right") byIndex[k].first=text;
      else if(v.Position==="Left") byIndex[k].second=text;
    });
    Object.keys(byIndex).sort(function(a,b){return Number(a)-Number(b);}).forEach(function(k){
      var c=byIndex[k];
      if(!c.first||!c.second||c.first.length<3||c.second.length<3) return;
      result.push({lines:[c.first,c.second],author:author,source:"https://ganjoor.net"+String(data.FullUrl||"")});
    });
    return result;
  }
  async function categoryPoems(group) {
    var cat=await getJson("poets/"+group.path+"/_cat.json");
    var list=(cat.Poems||[]).slice();
    if(group.children && Array.isArray(cat.ChildCats)) {
      var kids=shuffle(cat.ChildCats.slice()).slice(0,14);
      var childCats=await Promise.all(kids.map(function(k){
        var p=String(k.FullUrl||"").split("/").filter(Boolean).join("/");
        return getJson("poets/"+p+"/_cat.json").catch(function(){return null;});
      }));
      childCats.forEach(function(c){if(c&&Array.isArray(c.Poems))list=list.concat(c.Poems);});
    }
    return shuffle(list).slice(0,group.limit);
  }
  var current=-1;
  function showNextPoem() {
    var slot=document.getElementById("gamePoemSlot");
    if(!slot || (window.PasurBroadcastState && window.PasurBroadcastState.active) || !poems.length) return;
    current=(current+1)%poems.length;
    var poem=poems[current], lines=slot.querySelectorAll(".game-poem-line");
    var author=slot.querySelector(".game-poem-author");
    if(lines[0]) lines[0].textContent=poem.lines[0];
    if(lines[1]) lines[1].textContent=poem.lines[1];
    if(author) author.textContent=poem.author;
    if(poem.source){
      slot.setAttribute("title","منبع: "+poem.source);
      slot.setAttribute("data-poem-source",poem.source);
    }
  }
  shuffle(poems);
  showNextPoem();
  window.setInterval(showNextPoem,60000);
  async function buildClassicsPool() {
    var cached=null;
    try{cached=JSON.parse(localStorage.getItem(CACHE_KEY)||"null");}catch(e){}
    if(Array.isArray(cached)&&cached.length){
      poems=cached.slice(0,1000); shuffle(poems); current=-1; showNextPoem();
      if(poems.length>=1000) return;
    }
    var taskGroups=await Promise.all(groups.map(async function(g){
      try{return {group:g,items:await categoryPoems(g)};}catch(e){return {group:g,items:[]};}
    }));
    taskGroups.forEach(function(x){x.items=shuffle(x.items||[]);x.next=0;});
    var allTasks=[];
    for(var round=0;round<120;round++){
      var added=false;
      taskGroups.forEach(function(x){
        if(x.next<x.items.length && x.next<x.group.limit){
          allTasks.push({author:x.group.author,item:x.items[x.next++]}); added=true;
        }
      });
      if(!added) break;
    }
    var collected=[], seen=Object.create(null);
    if(Array.isArray(cached)) cached.forEach(function(p){
      if(p&&p.lines&&p.lines.length===2){
        var key=p.lines[0]+"|"+p.lines[1];
        if(!seen[key]){seen[key]=1;collected.push(p);}
      }
    });
    var cursor=0;
    async function worker(){
      while(cursor<allTasks.length && collected.length<1000){
        var task=allTasks[cursor++];
        try{
          var data=await getJson(poemPath(task.item.FullUrl));
          coupletsFrom(data,task.author).forEach(function(p){
            var key=p.lines[0]+"|"+p.lines[1];
            if(!seen[key] && collected.length<1000){seen[key]=1;collected.push(p);}
          });
        }catch(e){}
      }
    }
    await Promise.all([worker(),worker(),worker(),worker(),worker()]);
    if(collected.length){
      poems=shuffle(collected).slice(0,1000); current=-1; showNextPoem();
      try{localStorage.setItem(CACHE_KEY,JSON.stringify(poems));}catch(e){}
      var slot=document.getElementById("gamePoemSlot");
      if(slot) slot.setAttribute("data-classical-poem-count",String(poems.length));
    }
  }
  buildClassicsPool().catch(function(){});
  window.ShahCardClassicalPoems={count:function(){return poems.length;},source:"Ganjoor",refresh:showNextPoem};
\`;
const replacement = '<script id="game-poem-rotation">\\n(function () {\\n' + fallback + '\\n' + loader + '\\n})();\\n</script>';
fs.writeFileSync(file, html.slice(0, start) + replacement + html.slice(end), "utf8");
console.log("Patched", file, "with Ganjoor loader; fallback entries:", (fallback.match(/author:/g)||[]).length);
