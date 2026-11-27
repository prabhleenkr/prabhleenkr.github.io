/* dc-lite: a small static runtime for Design Component (.dc.html) files */
(function(){
var BASE = window.DC_BASE || 'src/';
var BLOB = window.DC_BLOB || 'blob/';
var defs = {}, cssDone = {};
function DCLogic(props){ this.props = props || {}; this.state = {}; }
DCLogic.prototype.setState = function(p){ var s=this; Object.assign(s.state, typeof p==='function'?p(s.state):p); if(!s._q){ s._q=true; Promise.resolve().then(function(){ s._q=false; s._render(); }); } };
window.DCLogic = DCLogic;
function fixBlobs(t){ return t.replace(/\/_blob\/([a-f0-9]+)/g, function(_,id){ return BLOB + id + (window.DC_EXT && DC_EXT[id] || ''); }); }
function load(name){
  if (defs[name]) return defs[name];
  return defs[name] = fetch(BASE + name + '.dc.html').then(function(r){return r.text();}).then(function(txt){
    txt = fixBlobs(txt);
    var doc = new DOMParser().parseFromString(txt, 'text/html');
    var xdc = doc.querySelector('x-dc');
    var helmet = xdc.querySelector('helmet');
    var head = [];
    if (helmet) { head = Array.prototype.slice.call(helmet.childNodes); helmet.remove(); }
    var sc = doc.querySelector('script[data-dc-script]');
    var props = {}; try { props = JSON.parse(sc.getAttribute('data-props')||'{}'); } catch(e){}
    var Cls = new Function('DCLogic', sc.textContent + '\n;return Component;')(DCLogic);
    var def = { name:name, tpl:xdc, head:head, props:props, Cls:Cls };
    var imports = Array.prototype.map.call(xdc.querySelectorAll('dc-import'), function(n){ return load(n.getAttribute('name')); });
    return Promise.all(imports).then(function(){ return def; });
  });
}
function addHead(def){
  if (cssDone[def.name]) return; cssDone[def.name]=true;
  def.head.forEach(function(n){ if(n.nodeType===1) document.head.appendChild(document.importNode(n,true)); });
}
function look(vals, path){
  path = path.trim();
  if (path==='true') return true; if (path==='false') return false; if (path==='null') return null;
  if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
  if (/^'.*'$|^".*"$/.test(path)) return path.slice(1,-1);
  var v = vals; path.split('.').forEach(function(k){ v = v==null?undefined:v[k]; }); return v;
}
var HOLE = /\{\{([^}]*)\}\}/g;
function interp(str, vals){
  var m = str.match(/^\s*\{\{([^}]*)\}\}\s*$/);
  if (m) return look(vals, m[1]);
  return str.replace(HOLE, function(_,p){ var v=look(vals,p); return v==null?'':String(v); });
}
function camel(s){ return s.replace(/-([a-z])/g,function(_,c){return c.toUpperCase();}); }
/* build a virtual tree */
function vbuild(node, vals, out){
  if (node.nodeType===3){ out.push({t:'#text', v: interp(node.nodeValue, vals)}); return; }
  if (node.nodeType!==1) return;
  var tag = node.localName;
  if (tag==='sc-for'){
    var list = look(vals, (node.getAttribute('list')||'').replace(/^\{\{|\}\}$/g,'')) || [];
    var as = node.getAttribute('as')||'item', idx=node.getAttribute('index-as');
    Array.prototype.forEach.call(list, function(it,i){ var v=Object.create(vals); v[as]=it; if(idx) v[idx]=i; kids(node, v, out); });
    return;
  }
  if (tag==='sc-if'){
    var cond = interp(node.getAttribute('value')||'', vals);
    if (cond && cond!=='false') kids(node, vals, out);
    return;
  }
  var attrs = {}, ev = {};
  Array.prototype.forEach.call(node.attributes, function(a){
    if (/^hint-/.test(a.name)) return;
    var v = interp(a.value, vals);
    if (/^on[a-z]+$/.test(a.name) && typeof v==='function'){ ev[a.name.slice(2)] = v; return; }
    attrs[a.name] = v;
  });
  var vn = {t:tag, ns:node.namespaceURI, a:attrs, e:ev, c:[]};
  if (tag==='dc-import'){ var p={}; for (var k in attrs) if (k!=='name') p[camel(k)]=attrs[k]; vn.props=p; vn.c=null; }
  else kids(node, vals, vn.c);
  out.push(vn);
}
function kids(node, vals, out){ var n=node.firstChild; while(n){ vbuild(n, vals, out); n=n.nextSibling; } }
/* patch */
function create(vn){
  if (vn.t==='#text') return document.createTextNode(vn.v==null?'':vn.v);
  var el = vn.ns && vn.ns!=='http://www.w3.org/1999/xhtml' ? document.createElementNS(vn.ns, vn.t) : document.createElement(vn.t);
  update(el, null, vn); return el;
}
function setAttr(el,k,v){
  if (k==='ref'){ if(typeof v==='function') { if(el.__ref!==v){ el.__ref=v; v(el);} } return; }
  if (v===false||v==null) { el.removeAttribute(k); return; }
  if (v===true) v='';
  if (typeof v!=='string') v=String(v);
  if (k==='value' && 'value' in el && el.value!==v) el.value=v;
  if (el.getAttribute(k)!==v) el.setAttribute(k,v);
}
function update(el, old, vn){
  var oa = old?old.a:{};
  for (var k in oa) if(!(k in vn.a) && k!=='ref') el.removeAttribute(k);
  for (var k2 in vn.a) setAttr(el,k2,vn.a[k2]);
  el.__h = el.__h || {};
  for (var e in vn.e){ if(!el.__h[e]){ (function(e){ el.addEventListener(e, function(x){ var f=el.__h[e]; if(f) f(x); }); })(e);} }
  for (var e2 in el.__h) el.__h[e2] = vn.e[e2] || null;
  if (vn.t==='dc-import'){ el.style.display='contents'; mountInto(el, vn.a.name, vn.props); return; }
  patchKids(el, old?old.c:[], vn.c);
}
function same(a,b){ return a && b && a.t===b.t && a.ns===b.ns; }
function patchKids(el, oc, nc){
  var nodes = Array.prototype.slice.call(el.childNodes);
  for (var i=0;i<nc.length;i++){
    var o=oc[i], n=nc[i], d=nodes[i];
    if (d && same(o,n)){
      if (n.t==='#text'){ if(d.nodeValue!==(n.v==null?'':String(n.v))) d.nodeValue=n.v==null?'':n.v; }
      else update(d,o,n);
    } else {
      var c=create(n); if (d) el.replaceChild(c,d); else el.appendChild(c);
    }
  }
  for (var j=nodes.length-1;j>=nc.length;j--) el.removeChild(nodes[j]);
}
function mountInto(host, name, props){
  var inst = host.__inst;
  if (inst){ inst.props = props; inst._render(); return; }
  defs[name].then(function(def){
    addHead(def);
    var p = {}; for (var k in def.props) if (k[0]!=='$' && def.props[k] && 'default' in def.props[k]) p[k]=def.props[k].default;
    Object.assign(p, props);
    var c = new def.Cls(p); if(!c.state) c.state={}; c.props = c.props || p;
    host.__inst = c; var vt = [];
    c._render = function(){ var vals = c.renderVals ? c.renderVals() : {}; var nv=[]; kids(def.tpl, vals, nv); patchKids(host, vt, nv); vt = nv; };
    c._render();
    if (c.componentDidMount) c.componentDidMount();
  });
}
window.dcMount = function(host, name, props){ return load(name).then(function(){ mountInto(host, name, props||{}); return new Promise(function(r){ setTimeout(r,50); }); }); };
})();
