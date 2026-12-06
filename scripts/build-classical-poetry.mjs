import { readFile, writeFile } from "node:fs/promises";

const RAW = "https://raw.githubusercontent.com/sajad2025/ganjoor/main/data/";
const CDN = "https://cdn.jsdelivr.net/gh/sajad2025/ganjoor@main/data/";
const PER_AUTHOR = 100;

const groups = [
  { slug: "hafez", author: "حافظ", allow: ["ghazal", "ghaside", "ghete", "robaee2"] },
  { slug: "saadi", author: "سعدی", allow: ["boostan", "divan"] },
  { slug: "moulavi", author: "مولانا", allow: ["masnavi", "ghazalsh"] },
  { slug: "vahshi", author: "وحشی بافقی", allow: ["ghazalv", "farhad-shirin"] },
  { slug: "bidel", author: "بیدل دهلوی", allow: ["ghazalbi"] },
  { slug: "shahriar", author: "شهریار", allow: ["gozidegh"] },
  { slug: "khayyam", author: "خیام", allow: ["mirafzali", "robaee"] },
  { slug: "ferdousi", author: "فردوسی", allow: ["shahname"] },
  { slug: "attar", author: "عطار", allow: ["divana", "asrarname", "manteghotteyr", "elahiname"] },
  { slug: "nezami", author: "نظامی", allow: ["5ganj"] },
  { slug: "saeb", author: "صائب", allow: ["divan-saeb"] },
  { slug: "khaghani", author: "خاقانی", allow: ["divankh"] },
  { slug: "jami", author: "جامی", allow: ["7ourang", "divanj"] },
  { slug: "roodaki", author: "رودکی", allow: ["baghimande", "masnaviha", "parakande", "robaeer"] }
];

function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

async function fetchJson(relative) {
  let lastError;
  for (const base of [RAW, CDN]) {
    try {
      const response = await fetch(base + relative, {
        headers: { "User-Agent": "ShahCard-Classical-Poetry-Builder" }
      });
      if (!response.ok) throw new Error("HTTP " + response.status + " for " + relative);
      return await response.json();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Could not fetch " + relative);
}

function flattenCategories(categories, prefix, allow, output) {
  for (const category of categories || []) {
    const path = prefix.concat(String(category.slug || ""));
    const matched = allow.some((part) => path.includes(part));
    if (matched && Array.isArray(category.poems)) {
      for (const poem of category.poems) {
        if (poem && poem.n !== undefined) output.push({ path: path.join("/"), n: String(poem.n) });
      }
    }
    flattenCategories(category.categories, path, allow, output);
  }
}

function extractCouplets(data, author) {
  const poem = data && data.poem;
  if (!poem || !Array.isArray(poem.verses)) return [];
  const pairs = new Map();

  for (const verse of poem.verses) {
    if (!verse || verse.coupletIndex === undefined || verse.coupletIndex === null) continue;
    const position = Number(verse.versePosition);
    if (position !== 0 && position !== 1) continue;

    const section = [
      verse.sectionIndex1 ?? 0,
      verse.sectionIndex2 ?? 0,
      verse.sectionIndex3 ?? 0,
      verse.sectionIndex4 ?? 0,
      verse.coupletIndex
    ].join(":");
    if (!pairs.has(section)) pairs.set(section, { order: Number(verse.vOrder) || 0 });
    const text = String(verse.text || "").replace(/\\s+/g, " ").trim();
    if (text.length < 3) continue;
    const pair = pairs.get(section);
    if (position === 0) pair.first = text;
    else pair.second = text;
  }

  return [...pairs.values()]
    .sort((a, b) => a.order - b.order)
    .filter((pair) => pair.first && pair.second)
    .map((pair) => ({
      lines: [pair.first, pair.second],
      author,
      title: String(poem.title || poem.fullTitle || ""),
      source: "https://ganjoor.net" + String(poem.fullUrl || "")
    }));
}

async function loadGroup(group) {
  const index = await fetchJson(group.slug + "/_index.json");
  const refs = [];
  flattenCategories(index.tree && index.tree.categories, [], group.allow, refs);
  shuffle(refs);

  const result = [];
  for (const ref of refs) {
    if (result.length >= PER_AUTHOR) break;
    try {
      const relative = group.slug + "/" + ref.path + "/" + encodeURIComponent(ref.n) + ".json";
      const data = await fetchJson(relative);
      for (const couplet of extractCouplets(data, group.author)) {
        if (result.length >= PER_AUTHOR) break;
        result.push(couplet);
      }
    } catch (error) {
      // A missing or malformed individual poem does not stop the rest of the corpus.
    }
  }
  console.log(group.author + ": " + result.length + " couplets");
  return result;
}

const batches = await Promise.all(groups.map(async (group) => {
  try {
    return await loadGroup(group);
  } catch (error) {
    console.warn("Skipping " + group.author + ":", String(error));
    return [];
  }
}));

const unique = [];
const seen = new Set();
for (const batch of batches) {
  for (const couplet of batch) {
    const key = couplet.lines.map((line) => line.normalize("NFC").replace(/\\s+/g, " ").trim()).join("|");
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(couplet);
    }
  }
}

if (unique.length < 1000) {
  throw new Error("Only " + unique.length + " unique verified couplets were collected; refusing to publish fewer than 1000.");
}

shuffle(unique);
const poems = unique.slice(0, 1000);
const authorCounts = {};
for (const poem of poems) authorCounts[poem.author] = (authorCounts[poem.author] || 0) + 1;

const corpus = {
  source: "Ganjoor",
  sourceRepository: "https://github.com/sajad2025/ganjoor",
  generatedAt: new Date().toISOString(),
  count: poems.length,
  authorCounts,
  poems
};
await writeFile("poetry-classics.json", JSON.stringify(corpus), "utf8");

const html = await readFile("app-v83-19.html", "utf8");
const replacement = [
  '<script id="game-poem-rotation">',
  '(function () {',
  '  "use strict";',
  '  var CACHE_KEY = "shahcard_ganjoor_classics_1000_v3";',
  '  var URLS = ["./poetry-classics.json", "https://raw.githubusercontent.com/tarfander6-eng/shahcard/shahcard/poetry-classics.json"];',
  '  var poems = [], current = -1;',
  '  function shuffle(a) { for (var i=a.length-1;i>0;i--) { var j=Math.floor(Math.random()*(i+1)),t=a[i];a[i]=a[j];a[j]=t; } return a; }',
  '  function showNextPoem() {',
  '    var slot=document.getElementById("gamePoemSlot");',
  '    if(!slot || (window.PasurBroadcastState && window.PasurBroadcastState.active) || !poems.length) return;',
  '    current=(current+1)%poems.length;',
  '    var poem=poems[current],lines=slot.querySelectorAll(".game-poem-line"),author=slot.querySelector(".game-poem-author");',
  '    if(lines[0]) lines[0].textContent=poem.lines[0];',
  '    if(lines[1]) lines[1].textContent=poem.lines[1];',
  '    if(author) author.textContent=poem.author;',
  '    if(poem.source){slot.setAttribute("title","منبع: "+poem.source+(poem.title?" — "+poem.title:""));slot.setAttribute("data-poem-source",poem.source);}',
  '    slot.setAttribute("data-classical-poem-count",String(poems.length));',
  '  }',
  '  function showLoading(){var s=document.getElementById("gamePoemSlot");if(!s)return;var l=s.querySelectorAll(".game-poem-line");if(l[0])l[0].textContent="در حال بارگذاری اشعار کلاسیک...";if(l[1])l[1].textContent="از گنجور";}',
  '  async function load(){',
  '    var cached=null;try{cached=JSON.parse(localStorage.getItem(CACHE_KEY)||"null");}catch(e){}',
  '    if(Array.isArray(cached)&&cached.length===1000){poems=shuffle(cached.slice());current=-1;showNextPoem();return;}',
  '    showLoading();var lastError=null;',
  '    for(var i=0;i<URLS.length;i++){try{var response=await fetch(URLS[i],{cache:"no-cache"});if(!response.ok)throw new Error("HTTP "+response.status);var data=await response.json();var list=Array.isArray(data)?data:data.poems;if(!Array.isArray(list)||list.length!==1000)throw new Error("Expected exactly 1000 couplets");poems=shuffle(list.slice());try{localStorage.setItem(CACHE_KEY,JSON.stringify(poems));}catch(e){}current=-1;showNextPoem();return;}catch(e){lastError=e;}}',
  '    var s=document.getElementById("gamePoemSlot"),l=s&&s.querySelectorAll(".game-poem-line");if(l&&l[0])l[0].textContent="دریافت اشعار کلاسیک ناموفق بود";if(l&&l[1])l[1].textContent="اتصال اینترنت را بررسی کنید";',
  '    if(lastError)console.warn("ShahCard poetry load failed:",lastError);',
  '  }',
  '  window.setInterval(showNextPoem,60000);',
  '  load();',
  '  var page=document.getElementById("p-game"),wasVisible=!!(page&&page.offsetParent!==null);',
  '  if(page&&window.MutationObserver)new MutationObserver(function(){var visible=page.offsetParent!==null;if(visible&&!wasVisible&&poems.length){shuffle(poems);current=-1;showNextPoem();}wasVisible=visible;}).observe(page,{attributes:true,attributeFilter:["class","style","hidden"]});',
  '  window.ShahCardClassicalPoems={count:function(){return poems.length;},getPoems:function(){return poems.slice();},refresh:showNextPoem};',
  '})();',
  '</script>'
].join("\n");

const pattern = /<script id="game-poem-rotation">[\\s\\S]*?<\\/script>/;
if (!pattern.test(html)) throw new Error("game-poem-rotation block was not found in app-v83-19.html");
await writeFile("app-v83-19.html", html.replace(pattern, replacement), "utf8");

console.log("Prepared exactly " + poems.length + " unique Ganjoor couplets and patched app-v83-19.html.");
console.log("Author distribution:", authorCounts);
